import gzip
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
rows = json.loads(gzip.decompress((ROOT / "events.json.gz").read_bytes()))
payload = [
    {
        "day": x["day"],
        "start": x["start"],
        "end": x["end"],
        "group": x["group"],
        "oil": x["oil"],
        "prod": x["gas"] + x["dist"],
        "net": round(x["net"], 6),
        "A": round(x["A"], 6),
        "B": round(x["B"], 6),
        "gap": round(sum(x["overnight"]), 6),
        "intra": round(sum(x["intraday"]), 6),
    }
    for x in rows
]
(ROOT / "viewer.html").write_text(
    (ROOT / "viewer.tpl")
    .read_text()
    .replace("__ROWS__", json.dumps(payload, separators=(",", ":")))
)
