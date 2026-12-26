"""Rebuild P2 independently. Retain same-style, same-pattern stocks as a diagnostic."""

import numpy as np
import pandas as pd

from run228 import HERE, REFS, base, lib, save, write


def lagged(vol, sign):
    pos = sign[-10:] > 0
    neg = sign[-10:] < 0
    a = pos.sum(axis=0)
    b = neg.sum(axis=0)
    rise = vol[1:] > vol[:-1]
    fall = vol[1:] < vol[:-1]
    u = (vol[1:] * pos).sum(axis=0)
    d = (vol[1:] * neg).sum(axis=0)
    return (
        np.isfinite(vol).all(axis=0)
        & (a >= 3)
        & (b >= 3)
        & ((pos & rise).sum(axis=0) >= (2 * a + 2) // 3)
        & ((neg & fall).sum(axis=0) >= (2 * b + 2) // 3)
        & (10 * u * b >= 13 * d * a)
    )


def main():
    e = pd.read_csv(HERE / "events.csv.gz", dtype={"code": str, "id": str})
    s = pd.read_csv(HERE / "selection.csv.gz")
    m = lib.Market()
    vol, sgn = base.raw_tape(m)
    paired = []
    for t, g in e.groupby("t"):
        test = g.j.to_numpy()
        assert (m.codes[test] == g.code).all()
        active = np.flatnonzero(
            m.pool[t] & np.isfinite(vol[t]) & np.isfinite(vol[t - 1]) & (m.c[t - 1] > 0)
        )
        valid = lagged(vol[t - 10 : t + 1, active], sgn[t - 10 : t + 1, active])
        assert np.array_equal(g.p2, valid[np.searchsorted(active, test)])
        candidates = active[valid & ~np.isin(active, s.loc[s.t == t, "j"])]
        for r in g[g.V].itertuples():
            peers = candidates[m.group[t, candidates] == m.group[t, r.j]]
            z, net, _, _ = m.legs(t, peers, t + 1 + lib.H)
            paired.append(
                {
                    "code": r.code,
                    "date": r.date,
                    "id": r.id,
                    "buy": r.buy,
                    "n": len(peers),
                    "net": r.net,
                    "control": z.mean() if len(peers) >= 5 else None,
                    "control_net": net.mean() if len(peers) >= 5 else None,
                }
            )
    f = pd.DataFrame(paired)
    save("peers.csv.gz", f)
    u = f.dropna()
    h = u.groupby("buy")[["net", "control", "control_net"]].mean()
    y = e[e.A & e.pattern_valid].dropna(subset=REFS + ["pattern_other"])
    diff = {}
    for col in ["net", *REFS]:
        z = y.groupby(["buy", "V"])[col].mean().unstack().dropna()
        diff[col] = {
            "days": len(z),
            "diff": (z[True] - z[False]).mean() if len(z) else None,
        }
    a = y[y.V].groupby("buy")[["net", *REFS]].mean().sort_values("net", ascending=False)
    trim = [{"removed": i, **a.iloc[i:].mean().to_dict()} for i in range(11)]
    result = {
        "same_pattern": {
            "n": len(u),
            "days": len(h),
            "net": h.net.mean(),
            "ctrl": h.control.mean(),
            "same_cost": (h.net - h.control_net).mean(),
            "delta": (h.net - h.control).mean(),
        },
        "within": diff,
        "trim": trim,
        "top10": a.head(10).reset_index().to_dict("records"),
    }
    write("audit.json", result)
    print(result)


if __name__ == "__main__":
    main()
