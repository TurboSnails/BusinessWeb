"""Measure a paired style spread. No trading signals are produced."""

import json

import numpy as np
import pandas as pd
from panel351 import FEATURES, HERE, KEY, OLD, RANKS, read, write

LEGS = ["six", "before", "gap", "post"]
VOLUME = ["preRatio", "postRatio"]
FIELDS = [*LEGS, *VOLUME, *FEATURES, *RANKS]


def combine():
    meta = read("features")
    old = pd.read_csv(
        OLD / "stocks.csv.gz", dtype={"code": str}, float_precision="round_trip"
    )
    keys = [*KEY, "code"]
    z = meta.merge(old[[*keys, "complete", *LEGS]], on=keys, validate="one_to_one")
    z = z.merge(read("volume"), on=keys, validate="one_to_one")
    assert len(z) == 28800
    for t in ("pre", "post"):
        z[t + "Ratio"] = z[t + "Volume"] / z.volBase
    pairs = read("links")
    idx = [*KEY, "industry"]
    for side in ["mid", "large"]:
        part = z[z.group.eq(side)][[*idx, "code", *FIELDS, "complete"]]
        pairs = pairs.merge(
            part.rename(
                columns={
                    c: side if c == "code" else side + "_" + c
                    for c in part
                    if c not in idx
                }
            ),
            on=[*idx, side],
            validate="one_to_one",
        )
    assert len(pairs) == len(read("links"))
    for f in FIELDS:
        pairs[f] = pairs["mid_" + f] - pairs["large_" + f]
    pairs["complete"] = pairs.mid_complete & pairs.large_complete
    assert pairs[RANKS].abs().max().max() <= 0.2 + 1e-12
    assert np.isfinite(pairs[FIELDS]).all().all()
    return z, pairs


def avgdiff(g, weights, fields):
    means = g.groupby(["group", "industry"])[fields].mean()
    d = (means.loc["mid"] - means.loc["large"]).loc[weights.index]
    assert not d.isna().any().any()
    return d.mul(weights, axis=0).sum() / weights.sum()


def event(z, p):
    allrows = z[z.covered]
    weight = allrows.groupby(["industry", "group"]).size().unstack().min(axis=1)
    used = p.groupby("industry").size()
    eligible = allrows[allrows.ready]
    pre = avgdiff(eligible, used, ["six", *FEATURES, *RANKS])
    daily = {
        "pairs": len(p),
        "sectorCount": len(used),
        "origCount": len(allrows),
        "validCount": len(eligible),
        "history": int(z.ready.sum()),
        "fullCount": int(p.complete.sum()),
        "original": avgdiff(allrows, weight, ["six"]).six,
        "reweight": avgdiff(allrows, used, ["six"]).six,
        "full": p.loc[p.complete, "six"].mean(),
        "share": p.six.gt(0).mean(),
        "median": p.six.median(),
        "rho": p.postRatio.rank().corr(p.post.rank()),
    }
    daily.update({"unpaired_" + k: v for k, v in pre.items()})
    daily.update(p[FIELDS].mean().to_dict())
    daily.update({k + "Median": p[k].median() for k in VOLUME})
    daily.update({k + "Positive": p[k].gt(0).mean() for k in VOLUME})
    daily.update(
        {
            side + "_" + k: p[side + "_" + k].mean()
            for side in ["mid", "large"]
            for k in [*LEGS, *VOLUME]
        }
    )
    daily.update({k + "Abs": p[k].abs().mean() for k in RANKS})
    return daily


def summarize(f, draws):
    out = {}
    assert len(f) == 18 and np.isfinite(f).all().all()
    for col in f:
        a = f[col]
        values = a.to_numpy()
        stats = {
            "mean": a.mean(),
            "post2014": a[a.index >= 2014].mean(),
            "post2016": a[a.index >= 2016].mean(),
            "drop2": a.drop(a.nlargest(2).index).mean(),
            "positive": int(a.gt(0).sum()),
            "median": a.median(),
            "low": a.min(),
            "high": a.max(),
            "leaveLow": (a.sum() - a.max()) / 17,
            "leaveHigh": (a.sum() - a.min()) / 17,
        }
        if col in [*LEGS, *VOLUME, "original", "unpaired_six", "full", "rho"]:
            stats["ci"] = np.quantile(
                values[draws].mean(axis=1), [0.025, 0.975]
            ).tolist()
        out[col] = stats
    return out


def main():
    z, p = combine()
    groups = z.groupby(KEY)
    rows = [
        {"year": key[0], "holiday": key[1], **event(groups.get_group(key), g)}
        for key, g in p.groupby(KEY)
    ]
    f = pd.DataFrame(rows).set_index(KEY).sort_index()
    old = pd.read_csv(OLD / "years.csv").set_index(KEY).sort_index()
    assert f.index.equals(old.index) and np.allclose(
        f.original, old.neutral_six, atol=1e-12, rtol=0.0
    )
    write(p, "pairs")
    f.to_csv(HERE / "years.csv")
    draws = np.random.default_rng(351).integers(0, 18, size=(99999, 18))
    a, b = f.xs("cny", level=1), f.xs("oct", level=1)
    outputs = {
        k: summarize(g, draws) for k, g in [("cny", a), ("oct", b), ("contrast", a - b)]
    }
    omit = {}
    for name in sorted(p.industry.unique()):
        d = p[p.industry != name].groupby(KEY).six.mean().unstack()
        assert len(d) == 18 and d.notna().all().all()
        omit[name] = {
            "cny": d.cny.mean(),
            "oct": d.oct.mean(),
            "contrast": (d.cny - d.oct).mean(),
        }
    out = {
        "stats": outputs,
        "omit": omit,
        "n": len(p),
        "unique": len(set(p.mid) | set(p.large)),
    }
    (HERE / "results.json").write_text(
        json.dumps(out, ensure_ascii=False, indent=2, default=float, allow_nan=False)
        + "\n"
    )
    for k, v in outputs.items():
        print(
            k,
            [
                (n, round(v[n]["mean"], 5))
                for n in [
                    "original",
                    "reweight",
                    "unpaired_six",
                    "six",
                    "before",
                    "gap",
                    "post",
                    "preRatio",
                    "postRatio",
                    "rho",
                ]
            ],
        )
        print(
            {
                s: round(i, 6) if not isinstance(i, list) else i
                for s, i in v["six"].items()
            }
        )


if __name__ == "__main__":
    main()
