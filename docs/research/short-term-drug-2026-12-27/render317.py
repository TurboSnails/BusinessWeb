"""Embed only daily summaries in the viewer. P&L stays based on actual orders."""

import json
from pathlib import Path

import pandas as pd

P = Path(__file__).resolve().parent
e = pd.read_csv(P / "events.csv.gz").dropna(subset=["style", "tape", "industry"])
r = json.loads((P / "results.json").read_text())["tests"]
c = json.loads((P / "checks.json").read_text())
out = {}
for k, b in r.items():
    d = e[e[k]].groupby("day")[["net", "industry", "style", "tape"]].mean()
    a = b["account"]
    out[k] = {
        "n": b["matched"],
        "ret": b["audit"]["tape"]["ret"],
        "profit": a["net_profit"],
        "buys": a["counts"]["buys"],
        "holm": b["holm"],
        "daily": [
            [date, *[round(v, 10) for v in row]]
            for date, row in zip(d.index, d.values.tolist(), strict=True)
        ],
    }
    if k in c:
        out[k]["best"] = c[k]["best"]["pnl"]
        out[k]["exBest"] = c[k]["exBest"]
(P / "viewer.html").write_text(
    (P / "viewer.tpl")
    .read_text()
    .replace("__ROWS__", json.dumps(out, ensure_ascii=False, separators=(",", ":")))
)
