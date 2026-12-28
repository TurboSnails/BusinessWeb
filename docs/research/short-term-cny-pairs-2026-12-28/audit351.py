"""Independent raw bar reconstruction and LP certificate for each industry."""

import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd
from scipy.optimize import linprog
from scipy.stats import rankdata, spearmanr

HERE = Path(__file__).resolve().parent
OLD = HERE.parent / "short-term-cny-industry-2026-12-25"
sys.path.insert(0, str(HERE.parents[2] / "research-py"))
from factorlab import store


def prove(mid, large):
    diff = mid[:, None, :] - large[None, :, :]
    i, j = np.where(np.abs(diff).max(axis=2) <= 0.20 + 1e-12)
    if not len(i):
        return 0, 0.0
    dist = (diff[i, j] ** 2).sum(axis=1)
    incidence = np.zeros((len(mid) + len(large), len(i)))
    incidence[i, np.arange(len(i))] = 1
    incidence[len(mid) + j, np.arange(len(i))] = 1
    # Bipartite matching polytope. Solve cardinality and cost as separate LPs.
    largest = linprog(-np.ones(len(i)), A_ub=incidence, b_ub=np.ones(len(incidence)))
    assert largest.success
    n = round(-largest.fun)
    cost = linprog(
        dist,
        A_ub=incidence,
        b_ub=np.ones(len(incidence)),
        A_eq=np.ones((1, len(i))),
        b_eq=[n],
        options={"dual_feasibility_tolerance": 1e-10},
    )
    assert cost.success
    return n, cost.fun


def main():
    read = lambda path: pd.read_csv(
        path,
        dtype={"code": str, "mid": str, "large": str},
        float_precision="round_trip",
    )
    feats = read(HERE / "features.csv.gz")
    pairs = read(HERE / "pairs.csv.gz")
    years = read(HERE / "years.csv").set_index(["year", "holiday"])
    universe = read(OLD / "stocks.csv.gz")
    cutoff = min(store.lockbox_start("cn"), pd.Timestamp("2023-11-01"))
    criteria = [("date", ">=", pd.Timestamp("2005-01-01")), ("date", "<", cutoff)]
    path = store.market_dir("cn") / "prices.parquet"
    days = pd.DatetimeIndex(
        sorted(pd.read_parquet(path, columns=["date"], filters=criteria).date.unique())
    )
    picks = days.get_indexer(pd.to_datetime(feats.pick.unique()))
    use = np.concatenate([days[i - 20 : i + 8] for i in picks])
    raw = pd.read_parquet(
        path,
        columns=[
            "date",
            "code",
            "volume",
            "amount",
            "mcap_float",
            "is_suspended",
            "open_adj",
            "close_adj",
        ],
        filters=criteria + [("date", "in", list(pd.to_datetime(use)))],
    )
    assert raw.date.max() < cutoff
    cols = ["volume", "amount", "mcap_float", "is_suspended", "open_adj", "close_adj"]
    grid = {k: raw.pivot(index="date", columns="code", values=k) for k in cols}
    n = 0
    errors = []
    count = 0
    for (y, h), frame in feats.groupby(["year", "holiday"]):
        f = frame.set_index("code")
        known = (
            universe[(universe.year == y) & (universe.holiday == h)]
            .set_index("code")
            .loc[f.index]
        )
        assert f.group.equals(known.group) and f.industry.equals(known.industry)
        i = days.get_loc(f.pick.iloc[0])
        v, a, cap, halt, op, cl = [
            grid[k]
            .reindex(index=days[i - 20 : i + 8], columns=f.index)
            .to_numpy(dtype=float, na_value=np.nan)
            for k in cols
        ]
        live = (halt == 0) & (v > 0)
        valid = (live & (a > 0) & (cap > 0) & (cl > 0))[:21].all(axis=0)
        assert np.array_equal(valid, f.ready)
        count += int(valid.sum())
        prices = cl[:21, valid]
        metrics = np.column_stack(
            [
                prices[-1] / prices[0] - 1,
                (np.diff(prices, axis=0) / prices[:-1]).std(axis=0, ddof=1),
                np.median(a[1:21, valid] / cap[1:21, valid], axis=0),
            ]
        )
        assert np.allclose(
            metrics,
            f.loc[valid, ["prior", "risk", "turn"]].to_numpy(),
            rtol=0,
            atol=1e-12,
        )
        # Use close ratios as in the plan so that floating-point ties have the same order.
        vol = (prices[1:] / prices[:-1] - 1).std(axis=0, ddof=1)
        metrics[:, 1] = vol
        rk = rankdata(metrics, axis=0) / len(prices[0])
        assert np.allclose(
            rk, f.loc[valid, ["priorRank", "riskRank", "turnRank"]].to_numpy()
        )
        p = pairs[(pairs.year == y) & (pairs.holiday == h)]
        assert p.mid.is_unique and p.large.is_unique
        ranks = pd.DataFrame(rk, index=f.index[valid])
        for ind, g in f.groupby("industry"):
            ok = min(g.group.eq("large").sum(), g.group.eq("mid").sum()) >= 3
            assert g.covered.eq(ok).all()
            if not ok:
                continue
            n += 1
            m = g.index[(g.group == "mid") & g.ready]
            b = g.index[(g.group == "large") & g.ready]
            howmany, price = prove(ranks.loc[m].values, ranks.loc[b].values)
            chosen = p[p.industry == ind]
            assert set(chosen.mid) <= set(m) and set(chosen.large) <= set(b)
            diff = ranks.loc[chosen.mid].values - ranks.loc[chosen.large].values
            assert (np.abs(diff) <= 0.2 + 1e-12).all() and len(chosen) == howmany
            errors.append(abs(price - np.sum(diff**2)))
            assert errors[-1] < 1e-8, (y, h, ind, errors[-1])
        l = f.index.get_indexer(p.mid)
        r = f.index.get_indexer(p.large)
        assert min(l.min(), r.min()) >= 0
        idx = np.r_[l, r]
        daily = np.where(live & (op > 0) & (cl > 0), cl, np.nan)
        marked = pd.DataFrame(daily).ffill().values
        opening = np.where(np.isfinite(daily[25]), op[25], marked[24])
        level = marked[21], marked[24], opening, marked[27]
        vols = np.where(live, v, 0)
        baseline = np.median(vols[1:21, idx], axis=0)
        for k, arr in {
            "six": level[3][idx] / level[0][idx] - 1,
            "before": level[1][idx] / level[0][idx] - 1,
            "gap": level[2][idx] / level[1][idx] - 1,
            "post": level[3][idx] / level[2][idx] - 1,
            "preRatio": vols[22:25, idx].mean(axis=0) / baseline,
            "postRatio": vols[25:28, idx].mean(axis=0) / baseline,
        }.items():
            assert np.allclose(
                arr, np.r_[p["mid_" + k], p["large_" + k]], atol=1e-11, rtol=0
            )
            assert (
                abs((arr[: len(l)] - arr[len(l) :]).mean() - years.loc[(y, h), k])
                < 1e-12
            )
        rho = spearmanr(p.post, p.postRatio).statistic
        assert abs(rho - years.loc[(y, h), "rho"]) < 1e-12
    out = {
        "panels": len(years),
        "rows": len(feats),
        "valid": count,
        "industries": n,
        "pairs": len(pairs),
        "maxCostError": max(errors),
        "last": str(raw.date.max().date()),
    }
    print(out)
    (HERE / "audit.json").write_text(json.dumps(out, indent=2) + "\n")


if __name__ == "__main__":
    main()
