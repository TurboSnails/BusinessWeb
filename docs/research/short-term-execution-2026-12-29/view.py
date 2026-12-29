"""Attach the audited paths to the offline comparison."""

import csv
import json
from pathlib import Path

root = Path(__file__).resolve().parent
s = json.loads((root / "summary.json").read_text())
with (root / "runs/1/trades.csv").open() as f:
    rows = list(csv.DictReader(f))
for r in rows:
    for name in ("peak_cents", "loss_cents", "saved_cents", "stress_saved_cents"):
        r[name] = int(r[name])
s["rows"] = sorted(rows, key=lambda r: -r["loss_cents"] / r["peak_cents"])
for name, items in [
    ("all", rows),
    ("deep", [r for r in rows if r["loss_cents"] * 100 >= 3 * r["peak_cents"]]),
]:
    d = s[name]
    assert len(items) == d["count"]
    for scenario, key in [
        ("original", "saved_cents"),
        ("stress", "stress_saved_cents"),
    ]:
        assert sum(r[key] for r in items) == round(100 * d[scenario]["saved"])
(root / "viewer.html").write_text(
    (root / "viewer.tpl")
    .read_text()
    .replace("__DATA__", json.dumps(s, separators=(",", ":")))
)
