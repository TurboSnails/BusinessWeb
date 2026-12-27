import json
from pathlib import Path

here = Path(__file__).resolve().parent
data = json.loads((here / "results.json").read_text())
compact = json.dumps(data["days"], separators=(",", ":"))
(here / "viewer.html").write_text(
    (here / "viewer.tpl").read_text().replace("__DATA__", compact)
)
