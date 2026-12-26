"""L-265. One-day exchange repo. Quote unit 0.001 annual percentage point, money in cents."""

import gzip
import hashlib
import json
import sys
from datetime import date
from decimal import Decimal
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
REPO = HERE.parent / "short-term-repo-2026-12-25"
CASH = HERE.parent / "short-term-newcb-cash-2026-12-26"
START, END = "2022-11-14", "2026-12-22"
CODES = {"H": "sh204001", "S": "sz131810"}
URL = "https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?symbol={}&scale={}&ma=no&datalen=5000"
RULES = {m + t: [m + "15"] for m in CODES for t in ("10", "13", "14")} | {
    "X13": ["H13", "S13"],
    "X15": ["H15", "S15"],
}
INTERVALS = ["10", "13", "14", "15"]


def load(p):
    return json.loads(gzip.decompress(p.read_bytes()))


def write(d, name):
    (HERE / name).write_text(
        json.dumps(
            d, ensure_ascii=False, indent=2, allow_nan=False, default=lambda x: x.item()
        )
        + "\n"
    )


def table(d, name):
    (HERE / name).write_bytes(gzip.compress(d.to_csv(index=False).encode(), mtime=0))


def archive(folder):
    # Fixed snapshots, from separately cached responses. Current API windows roll.
    data = {}
    for m, c in CODES.items():
        for n in (60, 30, 5):
            raw = (folder / f"{c}_{n}").read_bytes()
            r = json.loads(raw)
            assert len(r) == 5000
            data[m + str(n)] = {
                "sha": hashlib.sha256(raw).hexdigest(),
                "url": URL.format(c, n),
                "rows": [
                    [x[k] for k in ["day", "open", "close", "high", "low", "volume"]]
                    for x in r
                    if START <= x["day"][:10] <= END
                ],
            }
    (HERE / "bars.json.gz").write_bytes(
        gzip.compress(json.dumps(data, separators=(",", ":")).encode(), mtime=0)
    )


def rate(x):
    n = Decimal(x) * 1000
    assert n == int(n)
    return int(n)


def bars(src, n):
    idx = (
        ["10:30", "11:30", "14:00", "15:00", "16:00"]
        if n == 60
        else [
            f"{t // 60:02}:{t % 60:02}"
            for start, end in [(570, 690), (780, 930)]
            for t in range(start + n, end + 1, n)
        ]
    )
    out = {}
    for dt, o, c, h, l, v in src["rows"]:
        d, t = dt.split()
        assert t[:5] in idx and t[5:] == ":00" and t[:5] not in out.setdefault(d, {})
        out[d][t[:5]] = [rate(o), rate(c), rate(h), rate(l), int(v)]
    good = {}
    for d, x in out.items():
        if sorted(x) != idx:
            continue
        if not all(
            0 <= l <= min(o, c) <= max(o, c) <= h and v > 0
            for o, c, h, l, v in x.values()
        ):
            continue
        good[d] = [x[t] for t in idx]
    return good


def combine(rows):
    return [
        rows[0][0],
        rows[-1][1],
        max(x[2] for x in rows),
        min(x[3] for x in rows),
        sum(x[4] for x in rows),
    ]


def reconstruct(rows, n):
    per = 60 // n
    return [combine(rows[i : i + per]) for i in range(0, len(rows), per)]


def settle(days, i):
    usable, withdraw = days[i + 1 : i + 3]
    return (
        usable,
        withdraw,
        (date.fromisoformat(withdraw) - date.fromisoformat(usable)).days,
    )


def make_panel():
    raw = load(HERE / "bars.json.gz")
    daily = load(REPO / "rates.json.gz")
    em = {
        m: {r[0]: [rate(x) for x in r[1:5]] for r in daily["em_" + m + "1"]["rows"]}
        for m in CODES
    }
    days = sorted(em["H"])
    assert days == sorted(em["S"]) and days[-3] == END
    data = {(m, n): bars(raw[m + str(n)], n) for m in CODES for n in [5, 30, 60]}
    rows = []
    missing = []
    for i, d in enumerate(days):
        if not START <= d <= END:
            continue
        if not all(d in data[m, 60] for m in CODES):
            missing.append(d)
            continue
        use, cash, span = settle(days, i)
        r = {"day": d, "usable": use, "withdraw": cash, "span": span}
        for m in CODES:
            h = data[m, 60][d]
            agg = combine(h)
            r[m + "daily"] = all(agg[j] == em[m][d][j] for j in (0, 2, 3))
            r[m + "close_diff"] = agg[1] - em[m][d][1]
            r[m + "1130"] = h[1][1]
            r[m + "1400"] = h[2][1]
            for k, slot in enumerate(INTERVALS, 1):
                r[m + slot] = h[k][0]
                r[m + slot + "_low"] = h[k][3]
            for n in (30, 5):
                z = data[m, n].get(d)
                r[m + "has" + str(n)] = bool(z)
                r[m + "ok" + str(n)] = bool(z) and reconstruct(z, n) == h
                if not z:
                    continue
                for k, slot in enumerate(INTERVALS, 1):
                    j = k * (60 // n)
                    r[m + slot + "_d" + str(n)] = z[j + int(not (n == 30 and k == 4))][
                        0
                    ]
                    if n == 5:
                        r[m + slot + "_bad"] = z[j][3]
        rows.append(r)
    df = pd.DataFrame(rows)
    df["valid"] = df.Hdaily & df.Sdaily
    for n in ("5", "30"):
        df["both" + n] = df["Hhas" + n] & df["Shas" + n]
        df["ok" + n] = df["Hok" + n] & df["Sok" + n]
    for t, stamp in [("13", "1130"), ("15", "1400")]:
        df["X" + t] = np.where(df["H" + stamp] >= df["S" + stamp], "H" + t, "S" + t)
    return df, missing


def interest(ticks, span, principal=100000):
    assert (
        np.all(np.asarray(ticks) >= 0)
        and np.all(np.asarray(span) >= 1)
        and np.all(np.asarray(principal) % 1000 == 0)
    )
    return (ticks * span * principal + 182500) // 365000 - principal // 1000


def quote(d, rule, suffix=""):
    if rule[0] == "X":
        t = rule[1:]
        return np.where(
            d[rule] == "H" + t, d["H" + t + suffix], d["S" + t + suffix]
        ).astype(np.int64)
    return d[rule + suffix].to_numpy(np.int64)


def legs(d, rule, ref, mode=""):
    same = d[rule].eq(ref).to_numpy() if rule[0] == "X" else np.zeros(len(d), bool)
    suffix = "" if mode == "shock" else mode
    x = quote(d, rule, suffix)
    y = quote(d, ref, "" if mode == "_bad" else suffix)
    if mode == "shock":
        x = np.maximum(0, x - 50)
    return np.where(same, y, x), y


def delta(d, rule, ref, mode="", principal=100000):
    x, y = legs(d, rule, ref, mode)
    days = d.span.to_numpy()
    return interest(x, days, principal) - interest(y, days, principal)


def bp(x, days):
    return float(np.sum(x) * 0.365 / np.sum(days))


def inference(x, span, reps=9999):
    n = len(x)
    u = x - x.mean()
    s = u @ u / n + 2 * sum((1 - j / 21) * (u[j:] @ u[:-j]) / n for j in range(1, 21))
    t = x.mean() / np.sqrt(max(s, 1e-20) / n)
    rng = np.random.default_rng(265)
    starts = rng.integers(0, n, (reps, (n + 20) // 21))
    lengths = np.minimum(21, n - np.arange(0, n, 21))

    def sample(v):
        c = np.r_[0, np.cumsum(np.r_[v, v[:21]])]
        return (c[starts + lengths] - c[starts]).sum(axis=1)

    vals = sample(x)
    p = (1 + np.count_nonzero(vals >= 2 * x.sum())) / (1 + reps)
    ci = np.quantile(0.365 * vals / sample(span), [0.025, 0.975])
    return {"t": t, "p": p, "ci": ci.tolist()}


def summary(x, span):
    return {
        "n": len(x),
        "accrued": int(span.sum()),
        "gain": x.sum() / 100,
        "bp": bp(x, span),
        "win": int((x > 0).sum()),
        "flat": int((x == 0).sum()),
        "loss": int((x < 0).sum()),
    }


def correction(ps):
    ordered = sorted(ps, key=ps.get)
    return dict(
        zip(
            ordered,
            np.minimum(
                1,
                np.maximum.accumulate(
                    [ps[k] * (len(ps) - i) for i, k in enumerate(ordered)]
                ),
            ),
        )
    )


def overlay(df):
    b = pd.read_csv(CASH / "balances.csv.gz", float_precision="round_trip")
    b = b[b.book == "all_15_NM"].copy()
    b["reused"] = b.day.shift(-1)
    b["cleared"] = b.day.shift(-2)
    assert np.allclose(
        b.cash.shift(1, fill_value=1e6) - b.paid, b.free, rtol=0, atol=1e-4
    )
    z = df.merge(
        b[b.cleared.notna()][["day", "principal", "span", "reused", "cleared", "free"]],
        on="day",
        suffixes=["", "_cb"],
        validate="one_to_one",
    )
    assert (
        (z.reused == z.usable).all()
        and (z.cleared == z.withdraw).all()
        and z.span.eq(z.span_cb).all()
    )
    assert z.principal.eq((z.free - 100).clip(lower=0) // 1000 * 1000).all()
    return z


def run():
    panel, missing = make_panel()
    d = panel[panel.valid].copy()
    table(panel, "panel.csv.gz")
    account = overlay(d)
    span = d.span.to_numpy()
    audit = {
        "all": len(panel),
        "missing": missing,
        "main": len(d),
        "first": d.day.iloc[0],
        "last": d.day.iloc[-1],
        "failed": panel.loc[~panel.valid, ["day", "Hdaily", "Sdaily"]].to_dict(
            "records"
        ),
        "coverage": {
            c: int(d[c].sum())
            for c in [
                "both5",
                "both30",
                "ok5",
                "ok30",
                "Hok5",
                "Sok5",
                "Hok30",
                "Sok30",
            ]
        },
        "cb_days": len(account),
        "cb_avg": account.principal.mean(),
        "cb_end": account.day.iloc[-1],
    }
    for m in CODES:
        audit[m + "close_changed"] = int((d[m + "close_diff"] != 0).sum())
    ledger = d[["day", "usable", "withdraw", "span", "X13", "X15"]].copy()
    strategies = {}
    tests = {}
    for k in ["H15", "S15", *RULES]:
        r = quote(d, k)
        net = interest(r, span)
        ledger[k + "_ticks"] = r
        ledger[k + "_cents"] = net
        account[k + "_cents"] = interest(
            quote(account, k),
            account.span.to_numpy(),
            account.principal.to_numpy(np.int64),
        )
        strategies[k] = {**summary(net, span), "cb": account[k + "_cents"].sum() / 100}
        if k[0] == "X":
            strategies[k]["chose_H"] = int(d[k].str.startswith("H").sum())
    for k, refs in RULES.items():
        tests[k] = {
            "p": 0.0,
            "gate": len(d) >= 750 and d.both5.sum() >= 60 and d.both30.sum() >= 250,
        }
        for ref in refs:
            x = delta(d, k, ref)
            stats = inference(x, span)
            checks = {}
            for name, z, mode in [
                ("daily_unrestricted", panel, ""),
                ("shock", d, "shock"),
                ("period_low", d, "_low"),
                ("delay30", d[d.both30], "_d30"),
                ("delay5", d[d.both5], "_d5"),
                ("adverse5", d[d.both5], "_bad"),
                ("base5", d[d.both5], ""),
                ("base30", d[d.both30], ""),
            ]:
                checks[name] = bp(delta(z, k, ref, mode), z.span)
            for name, mask in [("early", d.day < "2025"), ("late", d.day >= "2025")]:
                checks[name] = bp(x[mask], span[mask])
            take = np.argsort(x, kind="stable")[:-10]
            checks["drop10"] = bp(x[take], span[take])
            score = summary(x, span)
            tests[k][ref] = {
                **score,
                **stats,
                **checks,
                "cb_gain": strategies[k]["cb"] - strategies[ref]["cb"],
                "year": {
                    str(name): summary(x[idx], span[idx])
                    for name, idx in d.groupby(d.day.str[:4]).indices.items()
                },
                "by_span": {
                    str(name): summary(x[idx], span[idx])
                    for name, idx in d.groupby("span").indices.items()
                },
            }
            tests[k]["p"] = max(tests[k]["p"], stats["p"])
            tests[k]["gate"] = bool(
                tests[k]["gate"]
                and score["bp"] >= 5
                and stats["t"] >= 3
                and all(
                    checks[f] > 0
                    for f in [
                        "early",
                        "late",
                        "drop10",
                        "shock",
                        "daily_unrestricted",
                        "delay30",
                        "delay5",
                        "adverse5",
                    ]
                )
            )
    for k, p in correction({k: r["p"] for k, r in tests.items()}).items():
        tests[k].update(holm=p, watch=bool(p <= 0.05 and tests[k]["gate"]))
    table(ledger, "ledger.csv.gz")
    table(
        account[
            ["day", "principal", "span", "usable", "withdraw"]
            + [k + "_cents" for k in strategies]
        ],
        "overlay.csv.gz",
    )
    write(
        {
            "audit": audit,
            "strategies": strategies,
            "tests": tests,
            "X13_vs_H15": summary(delta(d, "X13", "H15"), span),
        },
        "results.json",
    )


if __name__ == "__main__":
    if len(sys.argv) > 1:
        archive(Path(sys.argv[1]))
    run()
