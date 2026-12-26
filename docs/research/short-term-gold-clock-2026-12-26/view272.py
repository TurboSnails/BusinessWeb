"""Produce a local, static viewer with intraday/gap attribution."""

import gzip
import json
from pathlib import Path

root = Path(__file__).resolve().parent
data = {}
for code, rows in json.loads(
    gzip.decompress((root / "panel.json.gz").read_bytes())
).items():
    data[code] = [
        [
            r[k]
            for k in (
                "day",
                "trade",
                "label",
                "fix",
                "spot",
                "ref",
                "open",
                "close",
                "status",
            )
        ]
        for r in rows
        if r["label"]
    ]
(root / "viewer.html").write_text(
    (root / "viewer.tpl")
    .read_text()
    .replace("RAW_DATA", json.dumps(data, separators=(",", ":")))
)
