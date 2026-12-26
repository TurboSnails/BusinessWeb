"""Same-day quota attribution and matched-dollar conditional portfolio resampling."""

import json
from itertools import permutations

import numpy as np
import pandas as pd

from traces244 import HERE, OLD, lib, read, write

RULES = ["GS", "GR", "ES", "ER", "US", "UR"]
B = 9999
START = 1e6


def daily(x, flag):
    assert not (x[flag] & ~x.N).any()
    g = x.groupby("day")
    z = g[["N", flag]].sum().rename(columns={"N": "n", flag: "k"})
    z["slots"] = g.size()
    share = z.k / z.n.clip(lower=1)
    for mode in ["main", "worst", "double", "later"]:
        a, b = flag + "_" + mode, "N_" + mode
        assert np.allclose(x[a], x[b].where(x[flag], 0), rtol=0, atol=1e-14)
        y = g[[a, b]].mean()
        z[mode] = y[a] - share * y[b]
        if mode == "main":
            z["selected"] = y[a]
            z["all"] = y[b]
            z["random"] = share * y[b]
            z["quota"] = z.random - z["all"]
    ok = (z.k > 0) & (z.k < z.n)
    assert np.allclose(z.main[~ok], 0)
    z.index = pd.to_datetime(z.index)
    return z


def report(z, cal):
    d = z.main
    t = lib.boot(d, pd.Series(1.0, index=z.index), cal, 10)
    choice = z[(z.k > 0) & (z.k < z.n)]
    t.update(
        z[["selected", "all", "random", "quota", "worst", "double", "later"]]
        .mean()
        .to_dict()
    )
    t.update(
        choice=len(choice),
        active=int((z.k > 0).sum()),
        early=d[d.index.year < 2022].mean(),
        late=d[d.index.year >= 2022].mean(),
        trim=d.drop(d.nlargest(10).index).mean(),
        conditional=choice.main.mean(),
        n=int(z.n.sum()),
        k=int(z.k.sum()),
    )
    return t


def dd(nav):
    return (nav / np.maximum.accumulate(nav, axis=-1) - 1).min(axis=-1)


def distribute(x, original):
    return {
        "actual": float(original),
        "mean": float(x.mean()),
        "interval": np.quantile(x, [0.025, 0.5, 0.975]).tolist(),
        "at_least": float((x >= original - 1e-8).mean()),
    }


def weights(amounts, n):
    # Row 0 is the observed allocation, followed by all ordered assignments.
    perms = np.array(list(permutations(range(n), len(amounts))))
    w = np.zeros((len(perms), n))
    w[np.arange(len(perms))[:, None], perms] = amounts
    assert np.allclose(w.mean(axis=0), sum(amounts) / n)
    return w


def batch(g, pool, curves, i, j):
    a = pd.concat([g, pool]).drop_duplicates("code")
    assert not g.code.duplicated().any() and len(a) <= 5
    w = weights(g.paid.to_numpy(), len(a))
    mv = np.stack([curves[row] for row in a.index]) / a.paid.to_numpy()[:, None]
    assert mv.shape == (len(a), j - i)
    profit = a.received.to_numpy() / a.paid.to_numpy() - 1
    ret = w @ profit
    held = w @ mv
    equal = profit[: len(g)].mean() * g.paid.sum()
    expected = profit.mean() * g.paid.sum()
    assert np.isclose(ret.mean(), expected)
    assert np.isclose(ret[0], (g.received - g.paid).sum())
    return (
        held,
        ret,
        {
            "bought": len(g),
            "pool": len(a),
            "paid": g.paid.sum(),
            "actual": ret[0],
            "expected": expected,
            "choice": equal - expected,
            "size": ret[0] - equal,
            "single_pool": len(a) == len(g),
        },
    )


def simulate(rule, f, p, curves, seed):
    rng = np.random.default_rng(seed)
    day = p[p.rule == rule].reset_index(drop=True)
    ix = dict(zip(day.date, day.index, strict=True))
    ref = f[f.rule == rule[0] + "N"]
    target = f[f.rule == rule]
    # Flows include original principal. Exposure is carried only before sale.
    cash = np.zeros((B + 1, len(day)))
    held = np.zeros_like(cash)
    out = []
    for (buy, sell), g in target.groupby(["buy", "sell"]):
        i, j = ix[buy], ix[sell]
        pool = ref[(ref.buy == buy) & (ref.sell == sell)]
        exposure, profit, r = batch(g, pool, curves, i, j)
        draw = np.r_[0, rng.integers(len(profit), size=B)]
        cash[:, i] -= r["paid"]
        cash[:, j] += profit[draw] + r["paid"]
        held[:, i:j] += exposure[draw]
        out.append(
            {
                "buy": buy,
                "sell": sell,
                "added": int((~g.code.isin(pool.code)).sum()),
                **r,
            }
        )
    np.cumsum(cash, axis=1, out=cash)
    cash += START
    # Also check the pre-sale cash after paying today's orders.
    free = (
        cash[:, :-1]
        - target.groupby("buy")
        .paid.sum()
        .reindex(day.date[1:], fill_value=0)
        .to_numpy()
    )
    mincash = min(cash.min(), free.min())
    del free
    assert mincash >= -1e-6 and not held[:, -1].any()
    assert np.allclose(cash[0], day.cash, atol=1e-6, rtol=0)
    assert np.allclose(held[0], day.exposure, atol=1e-6, rtol=0)
    held += cash
    del cash
    assert np.allclose(held[0], day.nav, atol=1e-6, rtol=0)
    pnl = held[:, -1] - START
    risk = dd(held)
    z = pd.DataFrame(out)
    diff = z.actual - z.expected
    exp = z.expected.sum()
    valid = z[~z.single_pool]
    assert abs(pnl[0] - z.actual.sum()) < 1e-6
    assert abs(pnl[0] - exp - z.choice.sum() - z["size"].sum()) < 1e-6
    assert abs(pnl[1:].mean() - exp) < 6 * pnl[1:].std() / np.sqrt(B) + 1e-6
    by_day = diff.groupby(z.buy).sum()
    summary = {
        "fills": len(target),
        "groups": len(z),
        "days": z.buy.nunique(),
        "choices": len(valid),
        "choice_days": valid.buy.nunique(),
        "added": int(z.added.sum()),
        "allocated": z.paid.sum(),
        "share": valid.paid.sum() / z.paid.sum(),
        "pnl": distribute(pnl[1:], pnl[0]),
        "dd": distribute(risk[1:], risk[0]),
        "expected": exp,
        "advantage": pnl[0] - exp,
        "selection": z.choice.sum(),
        "sizing": z["size"].sum(),
        "fixed_list_size": z.loc[z.single_pool, "size"].sum(),
        "cash_floor": mincash,
        "years": diff.groupby(z.buy.str[:4]).sum().to_dict(),
        "best": by_day.idxmax(),
        "best_value": by_day.max(),
        "trim": by_day.drop(by_day.nlargest(10).index).sum(),
    }
    return summary, z, pd.DataFrame({"pnl": pnl[1:], "dd": risk[1:]})


def main():
    f, p, e = map(read, ["fills", "paths", "events"])
    marks = read("marks", HERE)
    cal = pd.DatetimeIndex(p.loc[p.rule == "GN", "date"])
    assert cal.is_unique and cal.max() < lib.CUT <= pd.Timestamp("2023-11-01")
    curves = {}
    for key, g in marks.groupby("fill"):
        a = f.loc[key]
        assert np.array_equal(
            g["index"], np.arange(cal.get_loc(a.buy), cal.get_loc(a.sell))
        )
        curves[key] = g.mark.to_numpy()
    d, accounts, groups, sim, days = {}, {}, [], [], []
    base = json.loads((OLD / "results.json").read_text())
    for i, rule in enumerate(RULES):
        z = daily(e[e.book == rule[0]], rule[1])
        days.append(z.reset_index().assign(rule=rule))
        d[rule] = report(z, cal)
        assert (
            abs(d[rule]["mean"] + d[rule]["quota"] - base["tests"][rule]["mean"])
            < 1e-12
        )
        accounts[rule], g, s = simulate(rule, f, p, curves, 24400 + i)
        groups.append(g.assign(rule=rule))
        sim.append(s.assign(rule=rule))
    for key, pval in lib.holm({k: x["p_boot"] for k, x in d.items()}).items():
        d[key]["holm"] = pval
    write(pd.concat(days), "daily")
    write(pd.concat(groups), "groups")
    write(pd.concat(sim), "sim")
    (HERE / "results.json").write_text(
        json.dumps({"quota": d, "money": accounts}, indent=2, allow_nan=False) + "\n"
    )


if __name__ == "__main__":
    main()
