"""Rebuild the local standalone L-394 sensitivity chart."""

import csv
import gzip
import json
from pathlib import Path

root = Path(__file__).resolve().parent
data = json.loads((root / "results.json").read_text())
with gzip.open(root / "orders.csv.gz", "rt") as file:
    rows = list(csv.DictReader(file))
for market, d in data.items():
    selected = [r for r in rows if r["market"] == market]
    d["pairs"] = [
        [int(r["diff"]), int(r["touch"])] for r in selected if r["high"] == r["limit"]
    ]
    assert sum(b - a for a, b in d["pairs"]) == d["touch"]["cents"] - d["main"]["cents"]
(root / "viewer.html").write_text(
    (root / "viewer.tpl")
    .read_text()
    .replace("__DATA__", json.dumps(data, separators=(",", ":"), ensure_ascii=False))
)
