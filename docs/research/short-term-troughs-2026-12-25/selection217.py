"""Explain the change in breach rates from standalone summaries to matched comparisons."""

import pandas as pd

from audit217 import load
from trough217 import HERE, save


def report(f, p, s):
    g = f[f.breach >= 0].copy()
    g["rate"] = (g.breach > 0).astype(float)
    totals = g.groupby(["date", "rule", s]).rate.mean().unstack()
    opposite = totals[False].rename("control")
    z = g[g[s]].join(opposite, on=["date", "rule"]).dropna(subset=["control"])

    def stage(a):
        d = a.groupby("date")[["rate", "control"]].mean()
        return {
            "n": len(a),
            "days": len(d),
            "own": d.rate.mean(),
            "other": d.control.mean(),
            "diff": (d.rate - d.control).mean(),
        }

    same = z[z.date.isin(p.date)]
    used = z.merge(p[["date", "code", "matched"]], on=["date", "code"], validate="1:1")
    return {
        "common": stage(z),
        "dates": stage(same),
        "eligible": stage(used),
        "matched": stage(used.assign(control=used.matched)),
    }


if __name__ == "__main__":
    f = load()
    pairs = pd.read_csv(
        HERE / "pairs.csv.gz", dtype={"code": str}, parse_dates=["date"]
    )
    obj = {s: report(f, pairs[pairs.signal == s], s) for s in ["P2", "up"]}
    print(obj)
    save("selection.json", obj)
