"""Concentration diagnostics specified in CHECK.md."""

import pandas as pd
from original343 import A, read, save, write


def main():
    decisions = read("decisions")
    raw = pd.read_csv(
        A / "events.csv.gz", usecols=["id", "path", "title", "date"], dtype={"id": str}
    )
    d = decisions[decisions["mode"] == "base"].merge(
        raw, on="id", validate="many_to_one"
    )
    out = {}
    rows = []
    for rule, x in d.groupby("rule"):
        company = x.groupby("code").gain.sum()
        annual = x[x.day >= "2021"].groupby(x.day.str[:4]).gain.sum()
        best = x.nlargest(1, "gain")
        worst = x.nsmallest(1, "gain")
        rows.extend([best.assign(extreme="max"), worst.assign(extreme="min")])
        out[rule] = {
            "immediate": int(x.i.eq(x.t).sum()),
            "entryGain": x.loc[x.i == x.t, "gain"].sum(),
            "laterGain": x.loc[x.i != x.t, "gain"].sum(),
            "top": company.idxmax(),
            "lessTop": company.sum() - company.max(),
            "bestLate": annual.idxmax() if len(annual) else None,
            "lessLate": annual.sum() - annual.max() if len(annual) > 1 else None,
            "median": x.gain.median(),
            "wins": int((x.gain > 0).sum()),
            "down": int((x.gain < 0).sum()),
            "tail": int(((x.received / x.paid - 1) <= -0.1).sum()),
            "tailAfter": int((((x.received + x.gain) / x.paid - 1) <= -0.1).sum()),
            "tailGain": x.loc[x.received <= x.paid * 0.9, "gain"].sum(),
        }
    save("extremes", pd.concat(rows, ignore_index=True))
    write("check", out)


if __name__ == "__main__":
    main()
