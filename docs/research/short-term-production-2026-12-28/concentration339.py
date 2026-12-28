"""Check how repeated disclosures by one issuer change daily and firm weights."""

import json
from pathlib import Path

import pandas as pd

HERE = Path(__file__).resolve().parent


def measure(x):
    g = x.groupby("day").mean(numeric_only=True)
    return dict(
        n=len(x),
        days=len(g),
        firms=x.code.nunique(),
        **{
            k: (float(g[k].mean()) if len(g) else None)
            for k in ["net", "style", "industry", "tape"]
        },
    )


def review(e):
    out = {}
    for k in ["P", "S", "R", "PV", "SV", "RV"]:
        x = e[e[k]].sort_values(["day", "code"])
        counts = x.groupby("code").size()
        main = counts.idxmax()
        power = x.title.str.contains("电站|发电|火电|水电|光伏|风电|并网|机组")
        avg = x.groupby("code").net.mean()
        out[k] = {
            "base": measure(x),
            "top": main,
            "topCount": int(counts.max()),
            "first": measure(x.drop_duplicates("code")),
            "other": measure(x[x.code != main]),
            "noPower": measure(x[~power]),
            "power": measure(x[power]),
            "firmMean": float(avg.mean()),
            "firmPositive": int((avg > 0).sum()),
            "noBest10": float(
                x.groupby("day").net.mean().sort_values().iloc[:-10].mean()
            )
            if x.day.nunique() > 10
            else None,
        }
    return out


if __name__ == "__main__":
    e = pd.read_csv(HERE / "events.csv.gz", dtype={"code": str}).dropna(
        subset=["style", "industry", "tape"]
    )
    (HERE / "concentration.json").write_text(
        json.dumps(review(e), indent=2, allow_nan=False) + "\n"
    )
