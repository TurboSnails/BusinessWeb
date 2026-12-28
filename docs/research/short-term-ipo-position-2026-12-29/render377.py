import json
from pathlib import Path

here = Path(__file__).resolve().parent
data = json.loads((here / "results.json").read_text())
assert all(not row["watch"] for row in data.values())
template = (here / "viewer.tpl").read_text()
assert template.count("__DATA__") == 1
(here / "viewer.html").write_text(
    template.replace("__DATA__", json.dumps(data, separators=(",", ":")))
)
