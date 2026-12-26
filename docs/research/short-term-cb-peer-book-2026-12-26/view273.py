import json
from pathlib import Path

root = Path(__file__).resolve().parent
data = [
    json.loads((root / (name + ".json")).read_text())
    for name in ["results", "allocation"]
]
(root / "viewer.html").write_text(
    (root / "viewer.tpl")
    .read_text()
    .replace("__DATA__", json.dumps(data, separators=(",", ":")))
)
