"""Embed only daily summaries in the viewer. P&L stays based on actual orders."""

import json
from pathlib import Path

import pandas as pd

P = Path(__file__).resolve().parent
raw = pd.read_csv(P / "events.csv.gz", dtype={"code": str})
e = raw.dropna(subset=["style", "tape", "industry"])
r = json.loads((P / "results.json").read_text())["tests"]
orders = pd.read_csv(P / "orders.csv.gz", dtype={"code": str})
bridge = json.loads((P / "bridge.json").read_text())
c = json.loads((P / "concentration.json").read_text())
execution = json.loads((P / "fillcheck.json").read_text())


def daily(x):
    return x.groupby("day")[
        ["net", "industry", "style", "tape", "ret", "overnight", "gross"]
    ].mean()


def rows(d):
    return [
        [date, *[round(v, 10) if pd.notna(v) else None for v in row]]
        for date, row in zip(d.index, d.values.tolist(), strict=True)
    ]


out = {}
for k, b in r.items():
    x = e[e[k]].sort_values(["day", "code"])
    d = daily(x)
    slices = {
        "first": x.drop_duplicates("code"),
        "other": x[x.code != c[k]["top"]],
        "noPower": x[~x.title.str.contains("电站|发电|火电|水电|光伏|风电|并网|机组")],
    }
    a = b["account"]
    out[k] = {
        "n": b["matched"],
        "bridge": bridge[k],
        "late": b["late"],
        "profit": a["net_profit"],
        "lateProfit": b["delay"]["nav"] - 1e6,
        "buys": a["counts"]["buys"],
        "holm": b["holm"],
        "daily": rows(d),
        "slices": {mode: rows(daily(subset)) for mode, subset in slices.items()},
        "concentration": c[k],
        "execution": execution[k],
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
    .replace("__ROWS__", json.dumps(out, ensure_ascii=False, separators=(",", ":")))
)
