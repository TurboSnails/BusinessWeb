"""Descriptive covariance attribution of the daily quota effect."""

import json

import pandas as pd

from traces244 import HERE, read, write


def explain(g):
    a = g.copy()
    a["rate"] = g.k / g.n.clip(lower=1)
    avg = a.rate.mean()
    a["local"] = a.groupby([g.day.str[:4], g.n]).rate.transform("mean")
    a["constant"] = (avg - 1) * a["all"]
    a["between"] = (a.local - avg) * a["all"]
    a["within"] = (a.rate - a.local) * a["all"]
    parts = ["constant", "between", "within", "main"]
    assert (a[parts].sum(axis=1) - a.selected + a["all"]).abs().max() < 1e-12
    n = len(a)
    z = a[parts + ["rate"]].mean().to_dict()
    z.update(
        positive_days=int((a.within > 1e-12).sum()),
        negative_days=int((a.within < -1e-12).sum()),
        best=a.day.loc[a.within.idxmax()],
        best_share=a.within.max() / n,
        trim=(a.within.sum() - a.within.nlargest(10).sum()) / n,
    )
    return z, a


if __name__ == "__main__":
    x = read("daily", HERE)
    result = {}
    rows = []
    for k, g in x.groupby("rule"):
        result[k], d = explain(g)
        rows.append(d)
    write(pd.concat(rows), "timing")
    (HERE / "timing.json").write_text(
        json.dumps(result, indent=2, allow_nan=False) + "\n"
    )
