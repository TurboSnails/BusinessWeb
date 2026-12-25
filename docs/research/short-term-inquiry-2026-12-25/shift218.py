"""Timing audit only. Do not compute returns following the revised reaction."""

import numpy as np
import pandas as pd

from audit218 import events
from fetch218 import HERE, write
from study218 import EPS, Market, base


def main():
    e = events().merge(
        pd.read_csv(HERE / "timing.csv", dtype={"id": str, "code": str}),
        on=["id", "code", "date", "day"],
        validate="1:1",
    )
    x = e[e.label.isin(["late", "in_session"])].copy()
    m = Market()
    v, _ = base.raw_tape(m)
    values = []
    for r in x.itertuples():
        t = r.t + 1
        assert m.days[t].strftime("%F") == r.buy
        pool = m.pool[t] & np.isfinite(v[t]) & np.isfinite(v[t - 1]) & (m.c[t - 1] > 0)
        if not pool[r.j]:
            values.append(np.nan)
            continue
        move = m.c[t, pool] / m.c[t - 1, pool] - 1
        values.append(m.c[t, r.j] / m.c[t - 1, r.j] - 1 - move.mean())
    x["next_relative"] = values
    x["next_resilient"] = x.next_relative.ge(-EPS).where(x.next_relative.notna())
    x[
        [
            "code",
            "id",
            "date",
            "clock",
            "label",
            "external",
            "R",
            "U",
            "relative",
            "buy",
            "next_relative",
            "next_resilient",
        ]
    ].to_csv(HERE / "shift.csv", index=False)
    out = {}
    for key, g in x.groupby("label"):
        out[key] = {
            "n": len(g),
            "today": int(g.R.sum()),
            "known": int(g.next_relative.count()),
            "tomorrow": int(g.next_resilient.sum()),
            "kept": int(g.loc[g.R, "next_resilient"].sum()),
            "overnight": g.overnight.mean(),
            "today_ret": g.ret.mean(),
            "lost": int(g.loc[g.R, "next_relative"].lt(-EPS).sum()),
        }
    print(out)
    write("shift.json", out)


if __name__ == "__main__":
    main()
