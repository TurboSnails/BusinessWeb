"""Produce a standalone local viewer for the registered trades."""

import gzip
import json
from pathlib import Path

base = Path(__file__).resolve().parent
stats = json.loads((base / "results.json").read_text())["rules"]
raw = json.loads(gzip.decompress((base / "months.json.gz").read_bytes()))
data = {}
for key, rows in raw.items():
    events = []
    for r in rows:
        z = {k: r[k] for k in ("month", "spread", "days", "status")}
        z["share"] = [round(v * 100, 1) for v in r["oiShare"]]
        if r["status"] == "done":
            z["start"] = r["days"].index(r["start"])
            z.update(
                {k: round(r["metrics"]["open"][k], 2) for k in ("gross", "net", "roll")}
            )
        events.append(z)
    data[key] = {"stats": stats[key], "events": events}
(base / "viewer.html").write_text(
    (base / "viewer.tpl")
    .read_text()
    .replace("DATA_HERE", json.dumps(data, separators=(",", ":")))
)
