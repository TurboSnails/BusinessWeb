"""L-216, block buyers on recorded public dates, pre-lockbox only."""

import sys
from collections import Counter, defaultdict

import numpy as np
import pandas as pd

from source216 import BLOCK, END, HERE, PRIOR, START, read, write

sys.path[:0] = [str(PRIOR), str(BLOCK)]
import l182
from stake215 import CUT, H, Market, base, fee, holm, lots, simulate

RULES = "BIRMU"


def tickets(wanted):
    by = defaultdict(list)
    for chunk in read(BLOCK / "blocks.json.gz")["blocks"]:
        for d, k, p, c, _, bid, ask, v, a in chunk["rows"]:
            if (
                (k, d) in wanted
                and min(p, c, v, a) > 0
                and abs(p * v - a) <= 0.01 * a + 1e-6
            ):
                by[k, d].append((p, v))
    return by


def hits(trades, r):
    return sum(
        abs(p - r["price"]) <= 0.005000001 and abs(v - r["qty"]) <= 50
        for p, v in trades
    )


def build(rows, by):
    groups = defaultdict(list)
    for r in rows:
        if r["notice"]:
            groups[r["code"], r["trade"], r["notice"]].append(r)
    out = []
    for (k, d, n), g in sorted(groups.items()):
        buys = [r for r in g if r["qty"] > 0]
        if not buys:
            continue
        assert START <= d <= n <= END
        sold = sum(-r["qty"] for r in g if r["qty"] < 0)
        bought = sum(r["qty"] for r in buys)
        count = Counter(min(hits(by.get((k, d), []), r), 2) for r in buys)
        out.append(
            {
                "code": k,
                "trade": d,
                "date": n,
                "qty": bought,
                "sold": sold,
                "equal": sold == bought,
                "direct": any(r["direct"] for r in buys),
                "block": sum(r["qty"] * r["price"] for r in buys) / bought,
                "unique": count[1],
                "many": count[2],
                "none": count[0],
                "lines": len(buys),
            }
        )
    return pd.DataFrame(out)


def load(m):
    raw = read(HERE / "disclosures.json.gz")
    by = tickets({(r["code"], r["trade"]) for r in raw if r["qty"] > 0})
    z = build(raw, by)
    z["date"] = pd.to_datetime(z.date)
    z["trade"] = pd.to_datetime(z.trade)
    z["t"] = m.days.searchsorted(z.date, side="right") - 1
    z["actual"] = m.days.get_indexer(z.trade)
    z["j"] = m.codes.get_indexer(z.code)
    audit = {
        "all_rows": len(raw),
        "buys": sum(r["qty"] > 0 for r in raw),
        "dated": int(z.lines.sum()),
        "days": len(z),
        "mixed": int((z.sold > 0).sum()),
        "equal": int(z.equal.sum()),
        "tickets": {k: int(z[k].sum()) for k in ("unique", "many", "none")},
        "missing": int(((z.j < 0) | (z.actual < 0)).sum()),
    }
    z = (
        z[(z.j >= 0) & (z.actual >= 0)]
        .sort_values(["date", "trade", "code"], ascending=[True, False, True])
        .drop_duplicates(["t", "j"])
        .reset_index(drop=True)
    )
    audit["distinct"] = len(z)
    z["day"] = m.days[z.t]
    z["weekend"] = z.date > z.day
    z["buy"] = m.days[z.t + 1]
    assert (
        (z.trade <= z.date).all()
        and (z.date < z.buy).all()
        and z.t.max() + H + 22 <= m.last
        and m.days[-1] < CUT <= pd.Timestamp("2023-11-01")
    )
    return z, audit


def exposure(m, z):
    vol, sgn = base.raw_tape(m)
    e = base.price(m, z, vol, sgn).drop(columns=["A", "D", "U", "Q", "P0"])
    e["B"] = True
    e["I"] = e.direct
    e["R"] = ~e.direct
    e["M"] = e.sold > 0
    e["U"] = ~e.M
    e["priorV"] = [
        bool(base.pattern(m, vol, sgn, t - 1, np.array([j]))[1][0])
        for t, j in zip(e.t, e.j, strict=True)
    ]
    e["fullV"] = [
        np.isfinite(vol[t - 10 : t + 1, j]).all() for t, j in zip(e.t, e.j, strict=True)
    ]
    e["prior_valid"] = [
        np.isfinite(vol[t - 11 : t, j]).all() for t, j in zip(e.t, e.j, strict=True)
    ]
    e["overlap"] = e.code.isin(pd.read_csv(PRIOR / "events.csv.gz", dtype=str).code)
    e["gap_days"] = e.t + 1 - e.actual
    del vol, sgn
    close = l182.matrix(m, "close")
    e["market"] = close[e.actual, e.j]
    e["factor"] = m.c[e.actual, e.j] / e.market
    del close
    e["premium"] = e.block / e.market - 1
    e["exit_in_trade_units"] = np.where(
        e.status == 0, m.o[e.t + 1, e.j] * (1 + e.gross) / e.factor, np.nan
    )
    return e


def account(m, z, ref, op, delay=0, slip=1):
    """Same list, fixed cash budget per order. Delay is a stress test, never a second signal."""
    start = m.days.searchsorted("2010-01-04")
    orders = {}
    for t, x in z.groupby("t"):
        j = x.j.to_numpy()
        rank = np.lexsort((j, -m.adv[t, j]))
        orders[t + 1 + delay] = j[rank[:5]]
    cash = nav = 1_000_000.0
    portfolio, series, pnl = {}, [], []
    orders_filled = []
    cnt = Counter()
    for i in range(start, m.last + 1):
        picks = orders.get(i, [])
        budget = min(0.02 * nav, cash / max(len(picks), 1))
        for j in picks:
            cnt["orders"] += 1
            if j in portfolio or not m.buy[i, j]:
                cnt["unfilled"] += 1
                continue
            code = str(m.codes[j])
            ceiling = np.floor(ref[i, j] * 1.05 * 100) / 100
            if op[i, j] > ceiling:
                cnt["above_limit"] += 1
                continue
            qty = lots(budget, ceiling, code)
            if not qty:
                cnt["too_small"] += 1
                continue
            value = qty * op[i, j]
            cost = value * (1 + slip * m.slip[i, j]) + fee(value, m.rb[i])
            assert cost <= budget and cost <= cash
            cash -= cost
            portfolio[j] = (i + H, value / m.o[i, j], cost)
            cnt["buys"] += 1
        for j, (due, units, cost) in list(portfolio.items()):
            if i < due or m.next_sell[i, j] != i:
                continue
            if i > due:
                cnt["delayed_sells"] += 1
            proceeds = units * m.o[i, j]
            received = proceeds * (1 - slip * m.slip[i, j]) - fee(proceeds, m.rs[i])
            cash += received
            pnl.append(received - cost)
            entry = due - H
            orders_filled.append(
                {
                    "code": m.codes[j],
                    "buy": m.days[entry],
                    "sell": m.days[i],
                    "paid": cost,
                    "pnl": received - cost,
                    "raw_open": op[entry, j],
                    "budgeted_limit": np.floor(ref[entry, j] * 1.05 * 100) / 100,
                }
            )
            del portfolio[j]
        exposure = sum(
            units * m.close_ff[i, j] for j, (_, units, _) in portfolio.items()
        )
        nav = cash + exposure
        assert nav > 0 and cash >= 0
        series.append((nav, exposure / nav))
    frame = pd.DataFrame(
        series, index=m.days[start : m.last + 1], columns=["nav", "exposure"]
    )
    if not portfolio:
        assert abs(cash - 1e6 - sum(pnl)) < 0.01
    years = (frame.index[-1] - frame.index[0]).days / 365.25
    annual = frame.nav.groupby(frame.index.year).last()
    return (
        pd.DataFrame(orders_filled),
        frame,
        {
            "counts": dict(cnt),
            "end_positions": len(portfolio),
            "nav": nav,
            "cagr": (nav / 1e6) ** (1 / years) - 1,
            "maxdd": (frame.nav / frame.nav.cummax() - 1).min(),
            "mean_exposure": frame.exposure.mean(),
            "peak_exposure": frame.exposure.max(),
            "win": float((np.array(pnl) > 0).mean()),
            "top10_profit": sum(sorted(pnl)[-10:]),
            "net_profit": nav - 1e6,
            "by_year": (annual / annual.shift(1, fill_value=1e6) - 1).to_dict(),
        },
    )


def output(df, name):
    df.to_csv(
        HERE / (name + ".csv.gz"),
        index=False,
        compression={"method": "gzip", "mtime": 0},
    )


def main():
    m = Market()
    z, audit = load(m)
    print(audit, flush=True)
    e = exposure(m, z)
    ref = l182.matrix(m, "ref_close")
    op = l182.matrix(m, "open")
    e["raw_open"] = op[e.t + 1, e.j]
    e["same_factor"] = np.isclose(
        m.o[e.t + 1, e.j] / e.raw_open, e.factor, rtol=1e-6, atol=1e-9
    )
    e["paid_more"] = m.o[e.t + 1, e.j] / (e.factor * e.block) - 1
    e["from_block"] = e.exit_in_trade_units / e.block - 1
    e.loc[e.status == 1, ["raw_open", "paid_more"]] = np.nan
    output(e, "events")
    tests = {k: base.evaluate(m, e[e[k]]) for k in RULES}
    orders = {}
    curves = {}
    for k, p in holm({k: r["p"] for k, r in tests.items()}).items():
        r = tests[k]
        s = e[e[k]]
        r.update(holm=p, watch=bool(r["screen"] and p <= 0.05))
        orders[k], curves[k], r["account"] = account(m, s, ref, op)
        x = simulate(m, s, ref, op)
        assert (
            abs(x["nav"] - r["account"]["nav"]) < 1e-6
            and x["counts"] == r["account"]["counts"]
        )
        print(k, r["n"], r["dates"], r["net"], p, x["nav"], flush=True)
    output(pd.concat(orders, names=["rule", "no"]).reset_index(), "orders")
    output(pd.concat(curves, names=["rule", "date"]).reset_index(), "curves")
    write(
        "results.json",
        {"audit": audit, "tests": tests, "last": str(m.days[m.last].date())},
    )


if __name__ == "__main__":
    main()
