"""L-215 historical events. Uses pre-lockbox prices through the L-162 adapter."""

import re
import sys
from collections import Counter

import numpy as np
import pandas as pd

from fetch215 import END, HERE, write
from source215 import classify, records, rows

PRIOR = HERE.parent / "short-term-first-buy-2026-12-25"
sys.path.insert(0, str(PRIOR))
import l185 as base
from l185 import CUT, REFS, H, Market, fee, holm, lots, simulate, store

RULES = "ACNRDV"


def control(title):
    return bool(re.search("控股股东|实际控制人|实控人", title))


def mark(z):
    u = z.sort_values(["code", "date", "id"]).copy()
    u["C"] = u.title.map(control)
    u["N"] = ~u.C
    dates = u[["code", "date"]].drop_duplicates().copy()
    dates["R"] = dates.groupby("code").date.diff().dt.days.between(1, 180)
    return u.merge(dates, how="left", on=["code", "date"], validate="many_to_one")


def load(m):
    assert CUT <= pd.Timestamp("2023-11-01") and H == 10 and m.days[-1] < CUT
    raw = rows()
    unique = {r["id"]: r for r in raw}
    assert all(r == unique[r["id"]] for r in raw)
    z = pd.DataFrame(records().values())
    z["level"] = [int(classify(r)) for r in z.to_dict("records")]
    z["date"] = pd.to_datetime(z.date)
    assert (
        pd.Timestamp("2015-01-01") <= z.date.min()
        and z.date.max() <= pd.Timestamp(END) < CUT
    )
    z = mark(z)
    z["t"] = m.days.searchsorted(z.date, side="right") - 1
    z["j"] = m.codes.get_indexer(z.code)
    audit = {
        "raw": len(raw),
        "unique": len(unique),
        "reasons": Counter(map(classify, unique.values())),
        "accepted": len(z),
        "absent": int((z.j < 0).sum()),
    }
    z = z[z.j >= 0].sort_values(["date", "id"]).drop_duplicates(["t", "j"])
    audit["distinct"] = len(z)
    z["day"] = m.days[z.t]
    z["buy"] = m.days[z.t + 1]
    z["weekend"] = z.date > z.day
    assert (
        (z.buy > z.date).all()
        and (z.day <= z.date).all()
        and z.t.max() + H + 22 <= m.last
    )
    return z.reset_index(drop=True), audit


def price(m, z):
    vol, sgn = base.raw_tape(m)
    e = base.price(m, z, vol, sgn)
    e["gap"] = m.o[e.t + 1, e.j] / m.c[e.t, e.j] - 1
    e["pattern_other"] = np.nan
    e["pattern_valid"] = False
    e["gap_style"] = np.nan
    for t, g in e.groupby("t"):
        ids = np.flatnonzero(
            m.pool[t] & np.isfinite(vol[t]) & np.isfinite(vol[t - 1]) & (m.c[t - 1] > 0)
        )
        selected = np.searchsorted(ids, g.j.to_numpy())
        others = ~np.isin(ids, z.loc[z.t == t, "j"])
        lab = m.group[t, ids]
        gap = m.o[t + 1, ids] / m.c[t, ids] - 1
        e.loc[g.index, "gap_style"] = base.benchmark(
            lab, others & np.isfinite(gap) & (gap > -1), gap
        )[selected]
        v = vol[t - 10 : t + 1, ids]
        p = base.patterns(v, sgn[t - 10 : t + 1, ids], m.c[t - 59 : t + 1, ids])[0][2]
        valid = np.isfinite(v).all(axis=0)
        assert (p[selected] == g.V).all()
        e.loc[g.index, "pattern_valid"] = valid[selected]
        e.loc[g.index, "pattern_other"] = base.benchmark(
            lab, others & valid, p.astype(float)
        )[selected]
    e.loc[~(e.gap > -1), "gap"] = np.nan
    return e


def matrix(m):
    raw = pd.read_parquet(
        store.market_dir("cn") / "prices.parquet",
        columns=["date", "code", "ref_close", "open"],
        filters=[("date", ">=", pd.Timestamp("2015-01-01")), ("date", "<", CUT)],
        use_threads=False,
    )
    i, j = m.days.get_indexer(raw.date), m.codes.get_indexer(raw.code)
    assert i.min() >= 0 and j.min() >= 0 and raw.date.max() < pd.Timestamp("2023-11-01")
    for col in ("ref_close", "open"):
        x = np.full(m.o.shape, np.nan)
        x[i, j] = raw[col].to_numpy(float)
        yield x


def account(m, z, ref, op, delay=0, slip=1):
    """Same list, fixed cash budget per order. Delay is a stress test, never a second signal."""
    start = m.days.searchsorted("2015-01-01")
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


def descriptive(e):
    v = e[e.pattern_valid & e.pattern_other.notna()]
    paired = v.groupby("day")[["V", "pattern_other"]].mean()
    y = e.dropna(subset=REFS)
    return {
        "pattern_n": len(v),
        "pattern_days": len(paired),
        "rate": paired.V.mean(),
        "control": paired.pattern_other.mean(),
        "both": (paired.V - paired.pattern_other).mean(),
        "groups": {
            k: {
                "n": len(s),
                "days": s.day.nunique(),
                "net": s.groupby("day").net.mean().mean(),
            }
            for k, s in [("yes", y[y.V]), ("no", y[~y.V])]
        },
    }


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
    e = price(m, z)
    audit["eligible"] = len(e)
    output(e.drop(columns=["U", "Q", "P0"]), "events")
    tests = {r: base.evaluate(m, e[e[r]]) for r in RULES}
    ref, op = matrix(m)
    orders = {}
    curves = {}
    for k, p in holm({k: r["p"] for k, r in tests.items()}).items():
        s = e[e[k]]
        u = s.dropna(subset=REFS + ["gap", "gap_style"])
        r = tests[k]
        r.update(
            holm=p,
            watch=bool(r["screen"] and p <= 0.05),
            gap=u.groupby("day").gap.mean().mean(),
            gap_n=len(u),
            gap_days=u.day.nunique(),
            gap_style=u.groupby("day").gap_style.mean().mean(),
        )
        orders[k], curves[k], r["account"] = account(m, s, ref, op)
        cross = simulate(m, s, ref, op)
        assert (
            abs(cross["nav"] - r["account"]["nav"]) < 1e-6
            and cross["counts"] == r["account"]["counts"]
        )
        print(
            k,
            r["n"],
            r["dates"],
            r["net"],
            r["gap"],
            p,
            r["account"]["nav"],
            flush=True,
        )
    output(pd.concat(orders, names=["rule", "no"]).reset_index(), "orders")
    output(pd.concat(curves, names=["rule", "date"]).reset_index(), "curves")
    write(
        "results.json",
        {
            "audit": audit,
            "tests": tests,
            "pattern": descriptive(e),
            "last": str(m.days[m.last].date()),
        },
    )


if __name__ == "__main__":
    main()
