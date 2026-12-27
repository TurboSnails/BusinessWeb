"""Write a dependency-free display of the eight original historical comparisons."""

import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
rows = json.loads((HERE / "months.json").read_text())
data = {}
for code, seq in rows.items():
    data[code] = []
    for r in seq:
        assert r["status"] == "ok"
        data[code].append(
            [
                r["month"],
                r["flagged"],
                *[
                    round(r[k] * 1e4 / r["nominal"], 6)
                    for k in ("net", "new", "future", "carry", "tracking", "ff", "ef")
                ],
            ]
        )
(HERE / "viewer.html").write_text(
    (HERE / "viewer.tpl")
    .read_text()
    .replace("__DATA__", json.dumps(data, separators=(",", ":")))
)
