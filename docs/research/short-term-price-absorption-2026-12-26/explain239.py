"""Descriptive follow-ups from CHECK.md. No use of outcomes in the four signals."""

import numpy as np
import pandas as pd

from audit239 import ID, read
from ordered239 import CUT, EPS, Market, raw_tape, save


def endpoints(c, lo, hi):
    assert len(c) == 20 and (lo <= hi).all()
    down = c / lo < 1 - EPS
    up = c / hi > 1 + EPS

    def first(a):
        return np.where(a.any(0), a.argmax(0) + 1, 21)

    d, u = first(down), first(up)
    return np.column_stack([d <= 5, d <= 20, d < u, u < d, (d == 21) & (u == 21)])


OUTCOMES = ["breach5", "breach20", "down_first", "up_first", "neither"]


def follow(m, live, e):
    t, j = m.days.get_indexer(e.date), m.codes.get_indexer(e.code)
    assert min(t) > 20 and max(t) + 20 < len(m.days) and min(j) >= 0

    def times(a, start, stop):
        return a[t + np.arange(start, stop)[:, None], j]

    ref = times(m.c, -19, 1)
    mid = (m.c[t - 3, j] + m.o[t - 3, j]) / 2
    l = e.rule.to_numpy() == "L"
    lo = np.where(l, ref.min(0), mid)
    hi = np.where(l, ref.max(0), m.c[t - 3, j])
    assert (ref[-1] / lo >= 1 - EPS).all()
    z = e.copy()
    z["inside"] = ref[-1] / hi <= 1 + EPS
    z["gap"] = np.where(live[t + 1, j], m.o[t + 1, j] / ref[-1] - 1, np.nan)
    z["valid"] = times(live, 1, 21).all(0)
    z[OUTCOMES] = endpoints(times(m.c, 1, 21), lo, hi).astype(float)
    z.loc[~z.valid, OUTCOMES] = np.nan
    return z


def summary(x, keys):
    ans = {"n": len(x), "dates": x.date.nunique()}
    for k in keys:
        a = x.groupby("date")[[k, k + "_peer"]].mean()
        ans[k] = {
            "hit": a[k].mean(),
            "peer": a[k + "_peer"].mean(),
            "diff": (a[k] - a[k + "_peer"]).mean(),
        }
    return ans


def compare(m, live, f, p):
    keys = OUTCOMES + ["gap", "gross"]
    target = follow(m, live, f[ID + ["gross"]])
    peers = follow(
        m, live, p[["date", "rule", "peer", "gross"]].rename(columns={"peer": "code"})
    )
    peers["code"] = p.code
    peers["has_gap"] = peers.gap.notna()
    means = peers.groupby(ID).agg(
        {
            **dict.fromkeys(keys, "mean"),
            "has_gap": "all",
            "inside": "all",
            "valid": "all",
        }
    )
    x = target.merge(means, on=ID, suffixes=("", "_peer"), validate="1:1")
    assert len(x) == f.C.notna().sum()
    x["observed"] = x.valid & x.valid_peer
    x["bounded"] = x.observed & x.inside & x.inside_peer
    x["both_gap"] = x.has_gap & x.gap.notna()
    x.loc[~x.observed, [k + "_peer" for k in OUTCOMES]] = np.nan
    x.loc[~x.both_gap, "gap_peer"] = np.nan
    save("support.csv.gz", x)
    out = {}
    for k, h in x.groupby("rule"):
        out[k] = {
            "n": len(h),
            "above": int((~h.inside).sum()),
            "all": summary(h[h.observed], OUTCOMES),
            "bounded": summary(h[h.bounded], OUTCOMES),
            "session": summary(h[h.both_gap], ["gap", "gross"]),
        }
    return out


def subset(m, live, s, v, f):
    """Independently identify price-only controls on all M event dates."""
    rows = []
    for t, h in f.groupby("t"):
        j = np.flatnonzero(m.pool[t] & live[t - 59 : t + 1].all(0))
        c = m.c[t - 3 : t + 1, j]
        o = m.o[t - 3 : t + 1, j]
        sign = s[t - 3 : t + 1, j]
        good = (sign[0] > 0) & (sign[1] < 0) & (sign[2] < 0) & (sign[3] > 0)
        good &= (
            (c[0] / o[0] >= 1.03 - EPS)
            & (c[1] / c[0] < 1 - EPS)
            & (c[2] / c[1] < 1 - EPS)
        )
        good &= (c[2] / ((o[0] + c[0]) / 2) >= 1 - EPS) & (c[3] / o[2] > 1 + EPS)
        a = j[good]
        assert np.isin(h.j, a).all()
        b = v[t - 23 : t + 1, a]
        vol = (
            (b[-4] >= 1.5 * np.median(b[:20], axis=0))
            & (b[-4] > b[-3])
            & (b[-3] > b[-2])
            & (b[-1] > b[-2])
        )
        assert sorted(a[vol]) == sorted(h.j)
        if vol.all():
            continue
        _, net, _, st = m.legs(t, a[~vol], t + 6)
        assert (st < 3).all()
        rows.append((h.date.iloc[0], len(h), len(net), h.net.mean(), net.mean()))
    alt = pd.DataFrame(rows, columns=["date", "hits", "controls", "net", "net_peer"])
    save("broad.csv.gz", alt)
    ans = summary(alt, ["net"])
    ans["events"] = alt.hits.sum()
    ans["controls"] = alt.controls.sum()
    return ans


def concentration(f):
    x = f.dropna(subset=["C_net"])
    d = (x.net - x.C_net).groupby(x.date).mean()
    counts = x.groupby("date").size()
    y = d.groupby(d.index.year).sum()
    deleted = {str(i): d[d.index.year != i].mean() for i in y.index}
    return {
        "matched": x.groupby("date").net.mean().mean(),
        "unmatched": f[f.C_net.isna()].groupby("date").net.mean().mean(),
        "raw": d.mean(),
        "best": d.nlargest(10).mean(),
        "no_best": d.drop(d.nlargest(10).index).mean(),
        "no_dense": d.drop(counts.nlargest(10).index).mean(),
        "top_year": int(y.idxmax()),
        "no_top": deleted[str(y.idxmax())],
        "leave_year": deleted,
    }


def main():
    assert CUT <= pd.Timestamp("2023-11-01")
    m = Market()
    v, s = raw_tape(m)
    live = np.isfinite(v) & (m.o > 0) & (m.c > 0)
    f, p = read("events"), read("pairs")
    mset = f[f.rule == "M"]
    out = {"m": concentration(mset), "broader": subset(m, live, s, v, mset)}
    out["support"] = compare(
        m, live, f[f.rule.isin(["L", "M"])], p[p.rule.isin(["L", "M"])]
    )
    save("follow.json", out)


if __name__ == "__main__":
    main()
