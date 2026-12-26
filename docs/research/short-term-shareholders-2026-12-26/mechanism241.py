"""Match ownership changes to the contemporaneous pattern and to the earlier pattern."""

import numpy as np
import pandas as pd

from panel241 import save


def match(a, edge):
    valid = a[a[edge + "_mixed"]].copy().reset_index(drop=True)
    valid["hit"] = valid[edge + "_p2"]
    valid["peers"] = 0
    valid["control"] = np.nan
    for _, g in valid.groupby(["b", "s"]):
        if not g.hit.any() or g.hit.all():
            continue
        i, k = g[g.hit], g[~g.hit]

        def diff(col, i=i, k=k):
            key = edge + "_" + col
            return np.abs(i[key].to_numpy()[:, None] - k[key].to_numpy())

        ok = (diff("r10") <= 0.02) & (diff("size") <= 1) & (diff("up") <= 1)
        n = ok.sum(axis=1)
        valid.loc[i.index, "peers"] = n
        valid.loc[i.index, "control"] = (
            ok.astype(int) @ k.decline.to_numpy(dtype=int) / np.where(n > 0, n, np.nan)
        )
    valid["difference"] = valid.decline.astype(float) - valid.control
    return valid


def interval(x, weight):
    # Delta method for event-weighted mean, calendar HAC, including days without matches.
    assert len(x) == len(weight) and weight.sum() > 0
    mu = x.sum() / weight.sum()
    u = x - mu * weight
    meat = u @ u + 2 * sum(
        (1 - lag / 31) * (u[lag:] @ u[:-lag]) for lag in range(1, min(len(u), 31))
    )
    se = np.sqrt(max(0, meat)) / weight.sum()
    return float(mu), float(se)


def summary(g):
    h = g[g.hit]
    y = h[h.peers > 0]

    def rate(x):
        return {"n": len(x), "decline": x.decline.mean(), "median": x.growth.median()}

    ans = {
        "pattern": rate(h),
        "other": rate(g[~g.hit]),
        "n": len(y),
        "codes": y.code.nunique(),
        "days": y.s.nunique(),
    }
    if y.empty:
        return ans
    values = y.groupby("s").difference.agg(["sum", "size"])
    a = values.reindex(range(y.s.min(), y.s.max() + 1), fill_value=0)
    mu, se = interval(a["sum"].to_numpy(), a["size"].to_numpy())
    assert abs(mu - y.difference.mean()) < 1e-12
    by_code = y.groupby("code").difference.mean()
    cuts = y.period.dt.year < 2021
    ans.update(
        hit=y.decline.mean(),
        control=y.control.mean(),
        diff=mu,
        se=se,
        lo=mu - 1.96 * se,
        hi=mu + 1.96 * se,
        code_avg=by_code.mean(),
        early=y.loc[cuts, "difference"].mean(),
        late=y.loc[~cuts, "difference"].mean(),
        median_peers=y.peers.median(),
        years=y.groupby(y.period.dt.year)
        .difference.agg(["size", "mean"])
        .to_dict("index"),
    )
    return ans


def diagnose(x):
    out = {}
    for edge in "sb":
        z = match(x, edge)
        out[edge] = {"all": summary(z), "exact": summary(z[z.span == 10])}
        save(
            "matches_" + edge + ".csv.gz",
            z.loc[
                z.hit,
                [
                    "code",
                    "period",
                    "start",
                    "span",
                    "growth",
                    "decline",
                    "peers",
                    "control",
                    "difference",
                ],
            ],
        )
    save("mechanism.json", out)


if __name__ == "__main__":
    from panel241 import read

    x = read("intervals")
    x["period"] = pd.to_datetime(x.period)
    diagnose(x)
