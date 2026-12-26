"""L-269: Two rules per index, four fills per completed spread trade.
Money in yuan. A change in the cost of one already-required roll is not standalone P&L.
"""

import csv
import gzip
import itertools
import json
import math
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path
from statistics import mean

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
OLD = HERE.parent / "short-term-futures-basis-2026-12-26"
EXP = HERE.parent / "short-term-expiry-2026-12-25/cffex.csv"
MULT = {"IH": 300, "IF": 300, "IC": 200, "IM": 200}
CAP = 3000000
B = 19999


def load():
    f = pd.read_csv(HERE / "contracts.csv.gz", dtype={"day": str})
    assert not f.duplicated(["day", "code"]).any() and not f.isna().any().any()
    old = pd.read_csv(OLD / "contracts.csv.gz", dtype={"day": str})
    cols = ["day", "code"]
    check = old.loc[old.day >= "20181001"].sort_values(cols).reset_index(drop=True)
    match = f[f.code.str[:2].isin(["IF", "IC"]) & (f.day < "20261201")].reset_index(
        drop=True
    )
    pd.testing.assert_frame_equal(check, match, check_exact=True)
    with EXP.open() as src:
        expiry = {
            r["yymm"]: r["expiry"].replace("-", "")
            for r in csv.DictReader(src)
            if r["yymm"] >= "1811"
        }
    expiry["2612"] = "20261218"
    last = f.groupby("code").day.max()
    for c in MULT:
        for m, d in expiry.items():
            if c != "IM" or m >= "2208":
                assert last[c + m] == d
    return f, expiry, len(match)


def nextmonth(m):
    return str(int(m) + (89 if m[-2:] == "12" else 1))


def signal(rule, oi):
    # List indices 0..10 = E-10 to E. E-3 signal enters at E-2.
    if rule == "A":
        return 1
    return next((i + 1 for i in range(1, 8) if oi[i] > 0 >= oi[i - 1]), None)


def fee(px, k):
    return (
        float(
            (Decimal(str(px)) * k / 10000).quantize(
                Decimal(".01"), rounding=ROUND_HALF_UP
            )
        )
        + 0.4 * k
    )


def quote(leg, which, k):
    if which != "vwap":
        return getattr(leg, which)
    v = leg.turnover * 10000 / (leg.volume * k)
    assert leg.low - 1e-5 <= v <= leg.high + 1e-5
    return v


def payoff(start, end, sign, k, which):
    a, b = [[quote(s, which, k) for s in pair] for pair in (start, end)]
    gross = sign * k * ((b[0] - a[0]) - (b[1] - a[1]))
    first, last = [sum(fee(p, k) for p in prices) for prices in (a, b)]
    return {
        "gross": gross,
        "entryFee": first,
        "exitFee": last,
        "net": gross - first - last,
        "double": gross - 2 * (first + last),
        "roll": gross - first + last,
        "rollDouble": gross - 2 * first + 2 * last,
        "rollAdverse": gross - first + last - 0.8 * k,
    }


def unavailable(pair):
    return any(
        s.volume <= 0 or s.open <= 0 or abs(s.open / s.pre_settle - 1) >= 0.095 - 1e-12
        for s in pair
    )


def row(code, rule, m, pairs, cash):
    k = MULT[code]
    direction = 1 if rule == "A" else -1
    oi = [f.oi - n.oi for n, f in pairs]
    j = signal(rule, oi)
    out = {
        "month": m,
        "expiry": pairs[-1][0].day,
        "near": pairs[0][0].code,
        "far": pairs[0][1].code,
        "oiGap": oi,
        "days": [p[0].day for p in pairs],
        "spread": [round(f.close - n.close, 5) for n, f in pairs],
        "oiShare": [f.oi / (f.oi + n.oi) for n, f in pairs],
        "status": "idle",
        "account": cash,
    }
    if j is None:
        return out
    entry = pairs[j]
    exit_pair = pairs[9]
    prev = pairs[j - 1]
    out.update(
        signal=prev[0].day,
        start=entry[0].day,
        end=exit_pair[0].day,
        length=9 - j,
        volPrior=min(r.volume for r in prev),
    )
    if out["volPrior"] < 100:
        out["status"] = "thin"
    elif sum(r.settle for r in prev) * k / 2 > cash:
        out["status"] = "reserve"
    elif unavailable(entry):
        out["status"] = "entry"
    elif unavailable(exit_pair):
        out["status"] = "unverified"
    else:
        out["status"] = "done"
    if out["status"] != "done":
        return out
    q = {
        key: payoff(entry, exit_pair, direction, k, key)
        for key in ["open", "close", "vwap"]
    }
    path = []
    for i in range(j, 10):
        current = pairs[i]
        end = i == 9
        prices = [r.open if end else r.settle for r in current]
        pnl = (
            direction * k * ((prices[0] - entry[0].open) - (prices[1] - entry[1].open))
        )
        margin = round(sum(prices) * k / 2, 2) if not end else 0
        balance = round(
            cash + pnl - q["open"]["entryFee"] - (q["open"]["exitFee"] if end else 0), 2
        )
        path.append([current[0].day, balance, margin])
    assert abs(path[-1][1] - cash - q["open"]["net"]) < 1e-5
    adverse = [
        k * ((r.low - r.open) if sign > 0 else (r.open - r.high))
        for sign, r in zip((direction, -direction), entry, strict=True)
    ]
    out.update(
        prices=[r.open for r in entry + exit_pair],
        volume=[r.volume for r in entry + exit_pair],
        marks=path,
        metrics=q,
        account=path[-1][1],
        single=adverse,
    )
    return out


def blocks(n):
    rng = np.random.default_rng(269)
    idx = rng.integers(n, size=(B, (n + 5) // 6, 1))
    return ((idx + np.arange(6)) % n).reshape(B, -1)[:, :n]


def inference(cash):
    v = np.array(cash, dtype=float)
    z = v - v.mean()
    lrv = z @ z + 2 * sum((1 - lag / 7) * (z[:-lag] @ z[lag:]) for lag in range(1, 7))
    dist = v[blocks(len(v))].mean(1)
    return {
        "t": float(v.sum() / math.sqrt(lrv)) if lrv > 1e-9 else None,
        "ci": np.quantile(dist, [0.025, 0.975]).tolist(),
        "p": (1 + int((dist >= 2 * v.mean() - 1e-8).sum())) / (B + 1),
    }


def summarize(rows):
    done = [r for r in rows if r["status"] == "done"]
    assert done

    def vector(field="net", mode="open"):
        return [r["metrics"][mode][field] if r["status"] == "done" else 0 for r in rows]

    net = vector()
    cut = len(rows) // 2
    path = [day for r in done for day in r["marks"]]
    nav = np.array([CAP] + [z[1] for z in path])
    assert abs(nav[-1] - CAP - sum(net)) < 1e-6
    summary = {
        "months": len(rows),
        "trades": len(done),
        "wins": sum(v > 0 for v in net),
        "net": mean(net),
        "tradeNet": mean([r["metrics"]["open"]["net"] for r in done]),
        "gross": mean(vector("gross")),
        "total": round(sum(net), 2),
        "double": mean(vector("double")),
        "close": mean(vector(mode="close")),
        "vwap": mean(vector(mode="vwap")),
        "first": mean(net[:cut]),
        "last": mean(net[cut:]),
        "trim": mean(sorted(net)[:-3]),
        "worst": min(net),
        "dd": float((nav / np.maximum.accumulate(nav) - 1).min()),
        "maxMargin": max(z[2] for z in path),
        "minFree": round(min(z[1] - z[2] for z in path), 2),
        "oneLeg": min(min(r["single"]) for r in done),
        "volume": min(min(r["volume"]) for r in done),
        "roll": mean(vector("roll")),
        "rollDouble": mean(vector("rollDouble")),
        "rollAdverse": mean(vector("rollAdverse")),
        "rollClose": mean(vector("roll", "close")),
        "rollWins": sum(z > 0 for z in vector("roll")),
        "rollCI": inference(vector("roll"))["ci"],
        "exits": sum(r["status"] == "unverified" for r in rows),
        **inference(net),
    }
    return summary


def holm(ps):
    old = 0
    out = {}
    for j, k in enumerate(sorted(ps, key=ps.get)):
        old = min(1.0, max(old, ps[k] * (len(ps) - j)))
        out[k] = old
    return out


def main():
    tape, exp, verified = load()
    days = sorted(tape.day.unique())
    bars = {(r.code, r.day): r for r in tape.itertuples(index=False)}
    results = {"overlap": verified, "rules": {}, "migration": {}}
    events = {}
    for c in MULT:
        migration = []
        histories = {"A": [], "B": []}
        balances = {"A": CAP, "B": CAP}
        for m, d in exp.items():
            if c == "IM" and m < "2208":
                continue
            i = days.index(d)
            pairs = [
                (bars[c + m, dt], bars[c + nextmonth(m), dt])
                for dt in days[i - 10 : i + 1]
            ]
            for a, b in pairs:
                assert a.day == b.day and min(a.volume, b.volume) > 0
            for before, after in itertools.pairwise(pairs):
                assert all(
                    q.settle == r.pre_settle for q, r in zip(before, after, strict=True)
                )
            for rule, history in histories.items():
                if history and history[-1]["status"] == "unverified":
                    raise ValueError((c, rule, m, "unverified exit"))
                item = row(c, rule, m, pairs, balances[rule])
                history.append(item)
                balances[rule] = item["account"]
            if m != "2612":
                a = histories["A"][-1]
                migration.append(
                    [a["oiShare"][1], a["oiShare"][9], a["spread"][9] - a["spread"][1]]
                )
        before, after, spread = np.array(migration).T
        results["migration"][c] = {
            "before": float(before.mean()),
            "after": float(after.mean()),
            "meanChange": float(spread.mean()),
            "shareGrew": int(sum(after > before)),
            "corr": float(np.corrcoef(after - before, spread)[0, 1]),
        }
        for rule, rows in histories.items():
            key = c + rule
            metric = summarize(rows[:-1])
            results["rules"][key] = metric
            events[key] = rows
    results["december"] = {
        key: {
            "status": rows[-1]["status"],
            "net": round(rows[-1]["metrics"]["open"]["net"], 2)
            if rows[-1]["status"] == "done"
            else 0,
        }
        for key, rows in events.items()
    }
    adj = holm({k: r["p"] for k, r in results["rules"].items()})
    for k, r in results["rules"].items():
        r["holm"] = adj[k]
        r["watch"] = bool(
            r["trades"] >= 36
            and r["t"] is not None
            and r["t"] >= 3
            and adj[k] <= 0.05
            and r["exits"] == 0
            and r["minFree"] >= 0
            and min(
                r[f]
                for f in ["net", "first", "last", "trim", "double", "close", "vwap"]
            )
            > 0
        )
        print(
            k,
            r["trades"],
            [
                round(r[f], 3)
                for f in (
                    "gross",
                    "net",
                    "first",
                    "last",
                    "close",
                    "vwap",
                    "roll",
                    "t",
                    "holm",
                )
            ],
            r["watch"],
        )
    (HERE / "results.json").write_text(
        json.dumps(results, indent=2, allow_nan=False) + "\n"
    )
    (HERE / "months.json.gz").write_bytes(
        gzip.compress(
            json.dumps(events, separators=(",", ":"), allow_nan=False).encode(), mtime=0
        )
    )


if __name__ == "__main__":
    main()
