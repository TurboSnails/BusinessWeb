"""Render each set of concurrent signals with entry and exit dates."""

import gzip
import json
from pathlib import Path

root = Path(__file__).resolve().parent
trades = json.loads(gzip.decompress((root / "events.json.gz").read_bytes()))
overlap = json.loads((root / "overlap.json").read_text())
data = {}
for key, events in trades.items():
    groups = []
    for e in events:
        if e["book"] == "traded":
            groups.append([])
        groups[-1].append(
            {
                k: e[k]
                for k in [
                    "date",
                    "entry",
                    "exit",
                    "net",
                    "side",
                    "code",
                    "open",
                    "out",
                    "oi",
                    "z",
                ]
            }
        )
    a = overlap[key]
    data[key] = {
        "groups": groups,
        "total": a["total"],
        "realized": a["realized"],
        "busy": a["busy"],
        "n": len(events),
    }
(root / "viewer.html").write_text(
    (root / "viewer.tpl")
    .read_text()
    .replace("PAYLOAD", json.dumps(data, separators=(",", ":")))
)
