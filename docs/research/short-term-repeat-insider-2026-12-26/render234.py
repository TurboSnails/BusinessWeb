"""Build a standalone report using only allowlisted fields."""

from pathlib import Path

import pandas as pd

root = Path(__file__).resolve().parent
f = pd.read_csv(root / "events.csv.gz", dtype={"code": str})
metrics = [
    "net",
    "late_net",
    "stress",
    *[c + s for c in ("style", "industry", "tape") for s in ("", "_late", "_double")],
]
rows = f[
    ["date", "buy", "t", "code", "last_trade", "buy_days", *"ASHLBV", *metrics]
].to_json(orient="records", double_precision=14)
html = (root / "viewer.template").read_text().replace("/*ROWS*/", rows)
for tag, path in [("STATS", "results"), ("AUDIT", "audit")]:
    html = html.replace("/*" + tag + "*/", (root / (path + ".json")).read_text())
(root / "viewer.html").write_text(html)
