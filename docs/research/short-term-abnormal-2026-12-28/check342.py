"""Post-study checks specified in CHECK.md. No changes to order simulation."""

import json

from explain342 import read
from study342 import HERE, TESTS, base


def summarize(x):
    d = x.groupby("day").net.mean()
    return {"n": len(x), "days": len(d), "net": base.avg(d)}


def check():
    events = read("events").dropna(subset=base.REFS)
    fills = read("fills")
    limits = read("limits")
    out = {}
    for k in TESTS:
        x = events[events[k]]
        best = x.groupby("day").net.mean().nlargest(2)
        f = fills[fills.rule == k]
        hits = (
            x[x.day.isin(best.index)]
            .merge(f[["id", "reason", "pnl"]], on="id", validate="one_to_one")
            .merge(
                limits[["id", "upper", "lower", "lowerExit", "haltExit"]],
                on="id",
                validate="one_to_one",
            )
        )
        assert len(hits) == x.day.isin(best.index).sum()
        r = {
            "best": best.to_dict(),
            "events": len(hits),
            "filled": int(hits.pnl.count()),
            "reasons": hits.reason.value_counts().to_dict(),
            "limits": hits[["upper", "lower", "lowerExit", "haltExit"]].sum().to_dict(),
            "profit": hits.pnl.sum(),
            "without": f.pnl.sum() - hits.pnl.sum(),
        }
        if k == "DV":
            hits[
                [
                    "code",
                    "id",
                    "kind",
                    "path",
                    "title",
                    "date",
                    "day",
                    "buy",
                    "net",
                    "reason",
                    "pnl",
                    "lower",
                    "upper",
                ]
            ].to_csv(HERE / "best.csv", index=False)
        if k in ["D", "U"]:
            r.update(
                paired=summarize(x[x.peer_code.notna()]),
                unpaired=summarize(x[x.peer_code.isna()]),
            )
            day = x.groupby(["day", "V"])[["net", "industry"]].mean().unstack().dropna()
            d = day.xs(True, level=1, axis=1) - day.xs(False, level=1, axis=1)
            r["both"] = {
                "days": len(d),
                "withV": day["net"][True].mean(),
                "withoutV": day["net"][False].mean(),
                "diff": d.net.mean(),
                "industryDiff": d.industry.mean(),
                "dropTwo": base.avg(d.net.sort_values().iloc[:-2]),
            }
        # Added after reviewing per-order vs per-day figures. No new orders.
        peaks = f.groupby("buy").size().nlargest(2)
        crowded = f[f.buy.isin(peaks.index)]
        r["density"] = {
            "perSignal": f.net.mean(),
            "perFill": f.loc[f.reason == "buys", "net"].mean(),
            "largestDates": peaks.to_dict(),
            "reasons": crowded.reason.value_counts().to_dict(),
            "elsewhere": f.loc[~f.buy.isin(peaks.index), "net"].mean(),
            "outside2015": f.loc[~f.buy.str.startswith("2015"), "net"].mean(),
        }
        out[k] = r
    (HERE / "check.json").write_text(json.dumps(out, allow_nan=False, indent=2) + "\n")


if __name__ == "__main__":
    check()
