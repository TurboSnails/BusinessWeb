"""Standalone viewer of the four historical quote proxies and gaps."""

import json
from pathlib import Path

root = Path(__file__).resolve().parent
data = json.loads((root / "results.json").read_text())
rows = []
for y in data["rows"]:
    q = y["windows"]["cny"]
    rows.append(
        {
            "year": y["year"],
            "v": q["variants"],
            "quotes": [{"key": k, **data["contracts"][k]} for k in q["keys"]],
        }
    )
(root / "viewer.html").write_text(
    (root / "viewer.tpl")
    .read_text()
    .replace("ROWS_HERE", json.dumps(rows, separators=(",", ":")))
)
