import json
from pathlib import Path

base = Path(__file__).parent
data = json.loads((base / "results.json").read_text())
catalog = json.loads(
    (base.parents[2] / "src/features/short-term-theme/reports.json").read_text()
)
payload = {
    "rows": data["rows"],
    "titles": {k: catalog[k]["title"] for k in data["groups"]},
}
(base / "viewer.html").write_text(
    (base / "viewer.tpl")
    .read_text()
    .replace("__DATA__", json.dumps(payload, ensure_ascii=False, separators=(",", ":")))
)
