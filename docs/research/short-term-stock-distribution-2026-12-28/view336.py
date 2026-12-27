"""Embed only daily summaries in the viewer. P&L stays based on actual orders."""

import json
from pathlib import Path

import pandas as pd

P = Path(__file__).resolve().parent
e = pd.read_csv(P / "events.csv.gz").dropna(subset=["style", "tape", "industry"])
r = json.loads((P / "results.json").read_text())["tests"]
orders = pd.read_csv(P / "orders.csv.gz")
bridge = json.loads((P / "bridge.json").read_text())
out = {}
for k, b in r.items():
    d = (
        e[e[k]]
        .groupby("day")[
            ["net", "industry", "style", "tape", "ret", "overnight", "gross"]
        ]
        .mean()
    )
    a = b["account"]
    out[k] = {
        "n": b["matched"],
        "bridge": bridge[k],
        "late": b["late"],
        "profit": a["net_profit"],
        "lateProfit": b["delay"]["nav"] - 1e6,
        "buys": a["counts"]["buys"],
        "holm": b["holm"],
        "daily": [
            [date, *[round(v, 10) if pd.notna(v) else None for v in row]]
            for date, row in zip(d.index, d.values.tolist(), strict=True)
        ],
    }
    best = orders.loc[orders.rule == k, "pnl"].max()
    if pd.notna(best):
        out[k]["best"] = best
        out[k]["exBest"] = a["net_profit"] - best
(P / "viewer.html").write_text(
    (P / "viewer.tpl")
    .read_text()
    .replace("__ROWS__", json.dumps(out, ensure_ascii=False, separators=(",", ":")))
)
