"""Rebuild a standalone report from the saved portfolio summaries."""

import json
from pathlib import Path

root = Path(__file__).resolve().parent
results = json.loads((root / "results.json").read_text())["rules"]
for data in results.values():
    for key in ("main", "ON", "PN", "pre", "post"):
        assert (
            max(
                abs(data[key][k]) * 10000
                for k in ("gross", "net", "bench", "diff", "double", "delay", "edge")
            )
            < 80
        )
(root / "viewer.html").write_text(
    (root / "viewer.tpl")
    .read_text()
    .replace("__DATA__", json.dumps(results, separators=(",", ":")))
)
