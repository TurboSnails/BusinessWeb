"""Post-hoc same-year comparison. No matched date is an investable signal."""

import numpy as np
import pandas as pd
from scipy.optimize import linear_sum_assignment

from data204 import CODES, HERE, PANEL, write
from stats204 import load_events


def match(h, l):
    distances = []
    for col in ["change", "multiple", "path"]:
        left, right = h[col].to_numpy(), l[col].to_numpy()
        if col == "change":
            dist = np.abs(left[:, None] - right) / 0.005
        else:
            dist = np.abs(np.log(left[:, None] / right)) / np.log(1.5)
        distances.append(dist)
    ok = np.max(distances, axis=0) <= 1 + 1e-12
    cost = np.where(ok, sum(distances), 4 * (1 + min(len(h), len(l))))
    i, j = linear_sum_assignment(cost)
    return [(h.index[a], l.index[b]) for a, b in zip(i, j) if ok[a, b]]


def main():
    events = load_events()
    s = pd.read_csv(PANEL, dtype={"asset": str})
    events = events.merge(
        s[["asset", "date", "p0"]], on=["asset", "date"], validate="one_to_one"
    )
    events["path"] = (events.d_ticks + events.u_ticks) / events.p0
    out = {}
    for k in CODES:
        t = (
            events[events.asset.eq(k) & events.signal.ne("-")]
            .set_index("date")
            .sort_index()
        )
        t["peer"] = events[events.asset.ne(k)].groupby("date").net.mean()
        all_pairs = []
        valid = t.dropna(subset=["peer"])
        for _, g in valid.groupby(valid.index.str[:4]):
            all_pairs.extend(match(g[g.signal.eq("H")], g[g.signal.eq("L")]))
        h, l = (t.loc[list(days)].reset_index() for days in zip(*all_pairs))
        diff = h.net - l.net
        market = h.peer - l.peer
        residual = diff - market

        def feat(x):
            return x[["change", "multiple", "path"]].mean().to_dict()

        out[k] = {
            "n": len(h),
            "before": {flag: feat(t[t.signal.eq(flag)]) for flag in "HL"},
            "after": {"H": feat(h), "L": feat(l)},
            "net": diff.mean(),
            "peer": market.mean(),
            "residual": residual.mean(),
            "trim": residual.nsmallest(len(h) - 10).mean(),
            "pairs": all_pairs,
        }
        print(
            k,
            len(h),
            *[round(out[k][v] * 1e4, 2) for v in ["net", "peer", "residual", "trim"]],
            *[round(out[k]["after"][f]["change"] * 1e4, 2) for f in "HL"],
        )
    write(HERE / "checks.json", out)


if __name__ == "__main__":
    main()
