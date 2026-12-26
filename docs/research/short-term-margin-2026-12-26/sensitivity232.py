"""Post hoc accounting check, no additional trading rule or parameter selection."""

import json

import pandas as pd

from fetch232 import HERE


def main():
    d = pd.read_csv(HERE / "reconcile.csv")
    bad = pd.PeriodIndex(d.loc[d.error > 1, "month"], freq="M")
    excluded = bad.union(bad + 1).astype(str)
    results = {"dates": bad.astype(str).tolist(), "patterns": {}, "trades": {}}
    for name in ["patterns", "persistence"]:
        f = pd.read_csv(HERE / (name + ".csv"))
        z = f[(f.venue == "sh") & ~f.month.isin(bad.astype(str))]
        for k, t in z.groupby("pattern"):
            row = results["patterns"].setdefault(k, {"n": len(t)})
            for col in (
                ["positive"] if name == "patterns" else ["today", "follow", "end"]
            ):
                row[col] = (t[col + "_hit"] - t[col + "_A"]).mean()
    a = pd.read_csv(HERE / "monthly.csv")
    for key, t in a[~a.month.isin(excluded)].groupby("rule"):
        results["trades"][key] = {
            "months": t.month.nunique(),
            "net": t.net.mean(),
            "A": (t.net - t.A_gross).mean(),
            "B": (t.net - t.B_gross).mean(),
            "paid": (t.net - t.A_net).mean(),
        }
    (HERE / "sensitivity.json").write_text(json.dumps(results, indent=2) + "\n")


if __name__ == "__main__":
    main()
