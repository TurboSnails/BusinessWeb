import json
from pathlib import Path

root = Path(__file__).resolve().parent
rows = json.loads((root / "results.json").read_text())["rows"]
(root / "viewer.html").write_text(
    (root / "viewer.tpl")
    .read_text()
    .replace("__ROWS__", json.dumps(rows, separators=(",", ":")))
)
