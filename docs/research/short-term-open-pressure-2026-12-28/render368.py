"""Render a standalone execution sensitivity chart using the reviewed values."""

import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
results = json.loads((HERE / "results.json").read_text())
audit = json.loads((HERE / "audit.json").read_text())
payload = {}
for key, r in results.items():
    values = {k: r[k] for k in ("bp", "atOpen", "afterOpen", "openMean", "laterMean")}
    assert abs(r["bp"] - r["atOpen"] - r["afterOpen"]) < 1e-9
    assert all(-12.5 <= r[k] <= 4 for k in ("atOpen", "afterOpen"))
    payload[key] = values | audit[key]
data = json.dumps(payload, ensure_ascii=False, allow_nan=False).replace("<", "\\u003c")
(HERE / "viewer.html").write_text(
    (HERE / "viewer.tpl").read_text().replace("__DATA__", data)
)
