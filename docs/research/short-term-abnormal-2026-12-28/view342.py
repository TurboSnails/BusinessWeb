"""Embed only daily summaries in the viewer. P&L stays based on actual orders."""

import json
from pathlib import Path

import pandas as pd
from explain342 import slices

P = Path(__file__).resolve().parent
raw = pd.read_csv(P / "events.csv.gz", dtype={"code": str})
raw = raw.sort_values(["day", "code"])
raw["firstDirection"] = ~raw.duplicated(["code", "kind"])
limits = json.loads((P / "audit.json").read_text())["accounts"]
e = raw.dropna(subset=["style", "tape", "industry"])
r = json.loads((P / "results.json").read_text())["tests"]
orders = pd.read_csv(P / "orders.csv.gz", dtype={"code": str})
post = json.loads((P / "check.json").read_text())
audit = json.loads((P / "explain.json").read_text())


def daily(x):
    return x.groupby("day")[
        ["net", "industry", "before", "tape", "ret", "overnight", "gross"]
    ].mean()


def rows(d):
    return [
        [date, *[round(v, 9) if pd.notna(v) else None for v in row]]
        for date, row in zip(d.index, d.values.tolist(), strict=True)
    ]


out = {}
for k, b in r.items():
    x = e[e[k]].sort_values(["day", "code"])
    d = daily(x)
    c = audit[k]

    a = b["account"]
    # A slice often contains an unchanged full-day row. Refer to its index.
    original = rows(d)
    keys = {tuple(row): i for i, row in enumerate(original)}

    def compact(subset, lookup=keys):
        return [lookup.get(tuple(row), row) for row in rows(daily(subset))]

    out[k] = {
        "n": b["matched"],
        "audit": c,
        "firms": x.code.nunique(),
        "limits": limits[k]["limits"],
        "stress": b["double"]["nav"] - 1e6,
        "late": b["late"],
        "profit": a["net_profit"],
        "lateProfit": b["delay"]["nav"] - 1e6,
        "buys": a["counts"]["buys"],
        "holm": b["holm"],
        "daily": original,
        "comparison": post[k[0]]["both"],
        "slices": {mode: compact(subset) for mode, subset in slices(x).items()},
    }
    out[k]["matchedMean"] = float(e.loc[e[k], "net"].mean())
    fills = orders[orders.rule == k].merge(
        raw[["code", "buy", "day"]], on=["code", "buy"], validate="one_to_one"
    )
    out[k]["years"] = [
        [str(year), len(g), g.net.mean() if len(g) else None, len(z), z.pnl.sum()]
        for year in sorted(set(raw.loc[raw[k], "day"].str[:4]))
        for g in [d[d.index.str.startswith(year)]]
        for z in [fills[fills.day.str.startswith(year)]]
    ]
    best = orders.loc[orders.rule == k, "pnl"].max()
    if pd.notna(best):
        out[k]["best"] = best
        out[k]["exBest"] = a["net_profit"] - best
(P / "viewer.html").write_text(
    (P / "viewer.tpl")
    .read_text()
    .replace(
        "__ROWS__",
        json.dumps(out, allow_nan=False, ensure_ascii=False, separators=(",", ":")),
    )
)
