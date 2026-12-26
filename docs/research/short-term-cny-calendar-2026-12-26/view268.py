import csv
import json
from pathlib import Path

root = Path(__file__).resolve().parent
source = json.loads((root / "results.json").read_text())
data = {}
for name, case in source["cases"].items():
    data[name] = {"records": case["annual"], "avg": case["groups"]["all"], "daily": {}}
with (root / "daily.csv").open() as f:
    for row in csv.DictReader(f):
        data[row["key"]]["daily"].setdefault(row["year"], []).append(
            [row["mmdd"], int(row["phase"]), round(float(row["y"]), 8)]
        )
(root / "viewer.html").write_text(
    (root / "viewer.tpl")
    .read_text()
    .replace("__INPUT__", json.dumps(data, separators=(",", ":")))
)
