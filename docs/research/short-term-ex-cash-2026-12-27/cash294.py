"""L-294. Raw prices define the state. Adjusted opens measure only subsequent returns."""

import json
import sys
from collections import Counter
from decimal import Decimal
from hashlib import sha256
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
BASE = HERE.parent / "short-term-events-2026-12-25"
sys.path.insert(0, str(BASE))
from account import fee, lots
from scan import CUT, OLD, Market, boot, holm, store

H = 5
START = "2015-09-09"
END = "2023-08-15"
RULES = ["A", "F", "M", "W", "HA", "HF", "HM", "HW"]
REFS = ["style", "industry", "tape"]


def digest():
    return sha256(
        b"".join(
            p.read_bytes()
            for p in [
                HERE / "PLAN.md",
                HERE / "events.csv.gz",
                HERE / "cash294.py",
                BASE / "scan.py",
                BASE / "account.py",
                OLD / "engine.py",
            ]
        )
    ).hexdigest()


def classify(previous, close, reference, cash10):
    if (
        not np.isfinite([previous, close, reference, cash10]).all()
        or min(previous, close, reference, cash10) <= 0
    ):
        return None
    p, c, b, cash = [Decimal(str(x)) for x in (previous, close, reference, cash10)]
    d = cash / 10
    if p <= d or abs(p - d - b) > Decimal(".01"):
        return None
    return (
        "F" if c >= p else "M" if c > p - d else "W",
        100 * d >= 3 * p,
        float(d / p),
        float(c / (p - d) - 1),
    )


def select(z, k):
    return z.loc[
        (z.high if k.startswith("H") else True) & ((z.state == k[-1]) | (k[-1] == "A"))
    ]


def read_raw(m):
    assert m.days[-1] < CUT <= pd.Timestamp("2023-11-01")
    raw = pd.read_parquet(
        store.market_dir("cn") / "prices.parquet",
        columns=[
            "code",
            "date",
            "open",
            "close",
            "ref_close",
            "volume",
            "is_suspended",
        ],
        filters=[("date", ">=", pd.Timestamp("2015-09-01")), ("date", "<", CUT)],
    )
    i, j = m.days.get_indexer(raw.date), m.codes.get_indexer(raw.code)
    assert i.min() >= 0 and j.min() >= 0
    op, cl, ref = [np.full(m.c.shape, np.nan) for _ in range(3)]
    op[i, j] = raw.open
    ref[i, j] = raw.ref_close
    cl[i, j] = raw.close.where((raw.volume > 0) & ~raw.is_suspended.fillna(True))
    return op, cl, ref


def candidates(m, cl, ref):
    file = HERE / "events.csv.gz"
    meta = json.loads((HERE / "source.json").read_text())
    assert sha256(file.read_bytes()).hexdigest() == meta["sha256"]
    z = pd.read_csv(file, dtype={"code": str}, parse_dates=["record", "ex"])
    assert len(z) == meta["count"] and z.ex.between(START, END).all()
    z["t"] = m.days.get_indexer(z.ex)
    z["j"] = m.codes.get_indexer(z.code)
    excluded = {int(t): g.j.to_numpy() for t, g in z.groupby("t")}
    n = {"raw": len(z)}
    z = z[
        ~z.duplicated(["ex", "code"], keep=False) & z.code.str.match("^(00|30|60|68)")
    ]
    n["uniqueSHSZ"] = len(z)
    z = z[
        (z.cash10 > 0) & (z[["split", "bonus", "transfer"]].fillna(0) == 0).all(axis=1)
    ]
    n["cashOnly"] = len(z)
    z = z[(z.t > 0) & (z.j >= 0) & (m.days.get_indexer(z.record) == z.t - 1)]
    n["linked"] = len(z)
    z = z[
        m.pool[z.t, z.j] & np.isfinite(cl[z.t - 1, z.j]) & (cl[z.t - 1, z.j] > 0)
    ].copy()
    n["pool"] = len(z)
    z["prev"] = cl[z.t - 1, z.j]
    z["close"] = cl[z.t, z.j]
    z["ref"] = ref[z.t, z.j]
    states = [classify(r.prev, r.close, r.ref, r.cash10) for r in z.itertuples()]
    valid = [v is not None for v in states]
    z = z[valid].copy()
    z[["state", "high", "cashYield", "exReturn"]] = pd.DataFrame(
        [v for v in states if v], index=z.index
    )
    n["eligible"] = len(z)
    z["explore"] = m.explore[z.j]
    z["pre3"] = m.c[z.t - 1, z.j] / m.c[z.t - 4, z.j] - 1
    z["gap"] = m.o[z.t + 1, z.j] / m.c[z.t, z.j] - 1
    return z, excluded, n


def benchmark(label, other, gross):
    count = np.bincount(label[other], minlength=int(label.max()) + 1)
    num = np.bincount(label[other], weights=gross[other], minlength=len(count))
    return (num / np.where(count >= 5, count, np.nan))[label]


def rank5(a):
    return np.argsort(np.argsort(a, kind="stable"), kind="stable") * 5 // len(a)


def price(m, z, excluded, op):
    rows = []
    for t, g in z.groupby("t"):
        e = g.copy()
        stocks = np.flatnonzero(m.pool[t])
        ix = np.searchsorted(stocks, e.j)
        assert (stocks[ix] == e.j).all()
        other = ~np.isin(stocks, excluded[t])
        r = m.c[t, stocks] / m.close_ff[t - 1, stocks] - 1
        v = m.amt[t, stocks] / m.adv[t, stocks]
        assert np.isfinite(r + v).all()
        labels = [m.group[t, stocks], m.ind[t, stocks], rank5(r) * 5 + rank5(v)]
        for delay in (0, 1):
            i = t + delay
            gross, net, stress, status = m.legs(i, stocks, i + 1 + H)
            assert np.isfinite(gross + net + stress).all() and max(status) < 3
            if not delay:
                for name, a in zip(
                    ("gross", "net", "stress", "status"),
                    (gross, net, stress, status),
                    strict=True,
                ):
                    e[name] = a[ix]
                due = m.next_sell[i + 1 + H, e.j]
                sell = np.minimum(i + 1 + H + 20, due)
                e["end"] = m.days[sell].where(e.status != 1)
                e["rawGross"] = np.where(
                    e.status == 0, op[sell, e.j] / op[i + 1, e.j] - 1, np.nan
                )
                e["deferred"] = (sell > i + 1 + H) & (e.status != 1)
            for name, label in zip(REFS, labels, strict=True):
                e[name + ("_late" if delay else "")] = (
                    net - benchmark(label, other, gross)
                )[ix]
        rows.append(e)
    return pd.concat(rows, ignore_index=True)


def evaluate(z, cal):
    use = z.dropna(subset=REFS)
    daily = use.groupby("ex")[["gross", "net", "stress", *REFS]].mean()
    raw = use.rawGross - use.gross
    res = {
        "signals": len(z),
        "n": len(use),
        "days": len(daily),
        "noBuy": int((use.status == 1).sum()),
        "stuck": int((use.status == 2).sum()),
        "deferred": int(use.deferred.sum()),
        "gross": daily.gross.mean(),
        "net": daily.net.mean(),
        "double": daily.stress.mean(),
        "win": (use.loc[use.status != 1, "net"] > 0).mean(),
        "annual": daily.groupby(daily.index.year).mean().to_dict("index"),
        "decomposition": use.groupby("ex")[["pre3", "exReturn", "gap"]]
        .mean()
        .mean()
        .to_dict(),
        "priceDiffCount": int((raw.abs() > 1e-6).sum()),
        "maxPriceDiff": raw.abs().max(),
    }
    res["screen"] = bool(
        len(daily) >= 100 and len(use) >= len(z) * 0.9 and res["net"] > 0
    )
    res["p"] = 0.0

    def average(x):
        return x.groupby(use.ex).mean().mean()

    for ref in REFS:
        s = daily[ref]
        stat = boot(s, pd.Series(1.0, index=s.index), cal, H)
        checks = {
            "before": s[s.index.year < 2020].mean(),
            "after": s[s.index.year >= 2020].mean(),
            "skip10": s.drop(s.nlargest(10).index).mean(),
            "weighted": use[ref].mean(),
            "explore": average(use[ref].where(use.explore)),
            "validate": average(use[ref].where(~use.explore)),
            "late": average(use[ref + "_late"]),
            "double": average(use[ref] + use.stress - use.net),
            "lost": average(use[ref] - (1 + use.net) * (use.status == 2)),
        }
        res[ref] = {**stat, **checks}
        res["p"] = max(res["p"], 1.0 if stat["p_boot"] is None else stat["p_boot"])
        res["screen"] &= bool(
            stat["mean"] >= 0.0025
            and (stat["t_hac"] or 0) >= 3
            and all(v > 0 for v in checks.values())
        )
    return res


def simulate(m, z, ref, op, delay=0, slip=1):
    orders = {}
    for t, g in z.groupby("t"):
        j = g.j.to_numpy()
        orders[t + 1 + delay] = j[np.lexsort((j, -m.adv[t, j]))[:5]]
    nav = cash = 1_000_000.0
    positions = {}
    fills = []
    curve = []
    stats = Counter()
    first = m.days.searchsorted(START)
    for i in range(first, m.last + 1):
        picks = orders.get(i, [])
        budget = min(0.02 * nav, cash / max(len(picks), 1))
        for j in picks:
            stats["orders"] += 1
            if j in positions or not m.buy[i, j]:
                stats["miss"] += 1
                continue
            code = m.codes[j]
            ceiling = np.floor(ref[i, j] * 105 + 1e-7) / 100
            if op[i, j] > ceiling:
                stats["limit"] += 1
                continue
            qty = lots(budget, ceiling, code)
            if not qty:
                stats["size"] += 1
                continue
            cost = qty * op[i, j] * (1 + slip * m.slip[i, j]) + fee(
                qty * op[i, j], m.rb[i]
            )
            assert cost <= budget and cost <= cash
            cash -= cost
            positions[j] = (i, qty, cost)
            stats["buys"] += 1
        for j, (b, qty, cost) in list(positions.items()):
            if i < b + H or m.next_sell[i, j] != i:
                continue
            value = op[b, j] * qty * m.o[i, j] / m.o[b, j]
            received = value * (1 - slip * m.slip[i, j]) - fee(value, m.rs[i])
            cash += received
            fills.append(
                [m.codes[j], m.days[b], m.days[i], qty, cost, received, received - cost]
            )
            del positions[j]
        exposure = sum(
            op[b, j] * qty * m.close_ff[i, j] / m.o[b, j]
            for j, (b, qty, _) in positions.items()
        )
        nav = cash + exposure
        assert nav > 0 and cash >= 0
        curve.append([m.days[i], nav, exposure / nav])
    trades = pd.DataFrame(
        fills, columns=["code", "buy", "sell", "qty", "cost", "received", "profit"]
    )
    timeline = pd.DataFrame(curve, columns=["day", "nav", "exposure"])
    if not positions:
        assert abs(trades.profit.sum() - nav + 1e6) < 0.01
    years = (m.days[m.last] - m.days[first]).days / 365.25
    summary = {
        "counts": dict(stats),
        "open": len(positions),
        "profit": nav - 1e6,
        "cagr": (nav / 1e6) ** (1 / years) - 1,
        "maxDD": (timeline.nav / timeline.nav.cummax() - 1).min(),
        "exposure": timeline.exposure.mean(),
        "skip10": nav - 1e6 - trades.profit.nlargest(10).sum(),
    }
    return summary, trades, timeline


def csv(df, name):
    df.to_csv(
        HERE / name,
        index=False,
        float_format="%.12g",
        compression={"method": "gzip", "mtime": 0},
    )


def run():
    m = Market()
    print("market loaded", m.days[m.last], flush=True)
    op, cl, ref = read_raw(m)
    z, excluded, flow = candidates(m, cl, ref)
    print(flow, flush=True)
    e = price(m, z, excluded, op)
    csv(e, "priced.csv.gz")
    out = {}
    trades = []
    curves = []
    for k in RULES:
        sample = select(e, k)
        r = evaluate(sample, m.days)
        r["account"], a, b = simulate(m, sample, ref, op)
        r["delay"] = simulate(m, sample, ref, op, delay=1)[0]
        r["doubleSlip"] = simulate(m, sample, ref, op, slip=2)[0]
        trades.append(a.assign(rule=k))
        curves.append(b.assign(rule=k))
        out[k] = r
        print(k, r["n"], r["days"], r["net"], r["account"]["profit"], flush=True)
    for k, p in holm({k: v["p"] for k, v in out.items()}).items():
        out[k]["holm"] = p
        out[k]["watch"] = bool(out[k]["screen"] and p <= 0.05)
    csv(pd.concat(trades), "fills.csv.gz")
    csv(pd.concat(curves), "accounts.csv.gz")
    data = {
        "hash": digest(),
        "flow": flow,
        "asOf": str(m.days[m.last].date()),
        "results": out,
    }
    (HERE / "results.json").write_text(
        json.dumps(data, indent=2, allow_nan=False, default=float) + "\n"
    )


if __name__ == "__main__":
    run()
