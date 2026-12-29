"""Build the offline chart from the matching published results."""

import json
from pathlib import Path

root = Path(__file__).resolve().parent
data = json.loads((root / "results.json").read_text())
(root / "viewer.html").write_text(
    (root / "viewer.tpl")
    .read_text()
    .replace("__DATA__", json.dumps(data, separators=(",", ":"), allow_nan=False))
)
