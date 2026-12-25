"""Hold shares fixed within each six-day event. Industry weights match at entry only."""

import json

import numpy as np
import pandas as pd

from industry194 import ETF, HERE, STEPS


def leg(prices):
    b, c, d = prices
    return np.array([d - 1, b - 1, c / b - 1, d / c - 1])


def metrics(v, w=None):
    path = leg(np.average(v, axis=0, weights=w))
    return dict(zip(STEPS, path, strict=True))


def contrast(group, w=None):
    a = metrics(group["mid"], w)
    b = metrics(group["large"], w)
    return {name: a[name] - b[name] for name in STEPS}


def pooled(f):
    return {g: rows[["B", "C", "D"]].to_numpy() for g, rows in f.groupby("group")}


def event(f):
    f = f.copy()
    for name in "bcd":
        f[name.upper()] = f[name] / f.a
    agg = f.groupby(["industry", "group"])[["B", "C", "D"]].mean()
    size = f.groupby(["industry", "group"]).size().unstack().fillna(0)
    match = size[size.min(axis=1) >= 3]
    by_ind = {k: agg.xs(k, level=1).loc[match.index].to_numpy() for k in ["large", "mid"]}
    w = match.min(axis=1).to_numpy()
    industries = pd.DataFrame(
        {
            "year": int(f.year.iloc[0]),
            "holiday": f.holiday.iloc[0],
            "industry": match.index,
            "n_large": match.large.astype(int).to_numpy(),
            "n_mid": match.mid.astype(int).to_numpy(),
            "weight": w / w.sum(),
            "large": by_ind["large"][:, 2] - 1,
            "mid": by_ind["mid"][:, 2] - 1,
        }
    )
    industries["diff"] = industries.mid - industries.large
    all_groups = pooled(f)
    r = {
        "year": int(f.year.iloc[0]),
        "holiday": f.holiday.iloc[0],
        **{k: f[k].iloc[0] for k in ["pick", "start", "last", "resume", "end"]},
        "raw": contrast(all_groups),
        "covered": contrast(pooled(f[f.industry.isin(match.index)])),
        "neutral": contrast(by_ind, w),
        "complete": contrast(pooled(f[f.complete])),
        "complete_neutral": complete_neutral(f[f.complete]),
        "large": metrics(all_groups["large"]),
        "mid": metrics(all_groups["mid"]),
        "matched_industries": len(match),
        "industry_median": industries["diff"].median(),
        "industry_wins": (industries["diff"] > 0).mean(),
        "unknown": int(f.industry.isna().sum()),
        "n_mid": int(match.mid.sum()),
        "n_large": int(match.large.sum()),
        "missing": int((~f.complete).sum()),
    }
    assert abs(r["neutral"]["six"] - industries.weight @ industries["diff"]) < 1e-10
    return r, industries


def complete_neutral(f):
    tab = f.groupby(["industry", "group"]).six.agg(["mean", "size"]).unstack().dropna()
    count = tab["size"].min(axis=1)
    valid = count >= 3
    return np.average((tab["mean"].mid - tab["mean"].large)[valid], weights=count[valid])


def describe(v, idx):
    v = np.asarray(v)
    assert len(v) == 18 and np.isfinite(v).all()
    leave = (v.sum() - v) / (len(v) - 1)
    ci = np.quantile(v[idx].mean(axis=1), [0.025, 0.975])
    return {
        "mean": v.mean(),
        "median": np.median(v),
        "wins": int((v > 0).sum()),
        "before_2014": v[:8].mean(),
        "from_2014": v[8:].mean(),
        "trim": np.sort(v)[:-2].mean(),
        "loo": [leave.min(), leave.max()],
        "ci": ci.tolist(),
        "worst": v.min(),
    }


def leave_sector(g):
    out = {}
    for name in sorted(g.industry.unique()):
        h = g[g.industry != name]
        z = (h["diff"] * h.weight).groupby(h.year).sum() / h.groupby("year").weight.sum()
        assert len(z) == 18
        out[name] = z.mean()
    return out


def main():
    f = pd.read_csv(HERE / "stocks.csv.gz", dtype={"code": str}, float_precision="round_trip")
    stats = []
    groups = []
    for _, x in f.groupby(["year", "holiday"]):
        r, g = event(x)
        stats.append(r)
        groups.append(g)
    sectors = pd.concat(groups, ignore_index=True)
    sectors.to_csv(HERE / "sectors.csv", index=False)
    tab = pd.json_normalize(stats, sep="_")
    etf = pd.DataFrame(json.loads(ETF.read_text())["510500"]["rows"])[["start", "end", "gross"]].rename(
        columns={"gross": "etf"}
    )
    tab = tab.merge(etf, on=["start", "end"], how="left", validate="1:1")
    assert len(tab) == 36 and tab.etf.notna().sum() == 10
    tab["composition"] = tab.covered_six - tab.neutral_six
    tab["coverage"] = tab.raw_six - tab.covered_six
    tab.to_csv(HERE / "years.csv", index=False)
    idx = np.random.default_rng(194).integers(0, 18, (100000, 18))
    tables = {k: z.set_index("year").sort_index() for k, z in tab.groupby("holiday")}
    tables["contrast"] = tables["cny"].select_dtypes("number") - tables["oct"].select_dtypes("number")
    report = {}
    for key, m in tables.items():
        s = {
            k: describe(m[k], idx)
            for k in m
            if k.startswith(("raw_", "covered_", "neutral_", "complete", "large_", "mid_"))
            or k in ["industry_wins", "industry_median", "composition", "coverage"]
        }
        if key != "contrast":
            s["without_sector"] = leave_sector(sectors[sectors.holiday == key])
            s["counts"] = {
                k: int(m[k].sum())
                for k in ["unknown", "n_mid", "n_large", "missing", "matched_industries"]
            }
        report[key] = s
        print(
            key,
            [
                (k, round(s[k]["mean"] * 100, 3), s[k]["wins"])
                for k in ["raw_six", "neutral_six", "neutral_before", "neutral_gap", "neutral_post"]
            ],
        )
    a = tables["cny"].dropna(subset=["etf"])
    report["etf"] = {
        "n": len(a),
        "mean": a.etf.mean(),
        "raw_corr": a.etf.corr(a.raw_six),
        "neutral_corr": a.etf.corr(a.neutral_six),
    }
    (HERE / "results.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2, allow_nan=False) + "\n"
    )


if __name__ == "__main__":
    main()
