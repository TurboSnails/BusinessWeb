import json
from pathlib import Path

folder = Path(__file__).resolve().parent
data = json.loads((folder / "results.json").read_text())
template = (folder / "viewer.tpl").read_text()
assert template.count("__DATA__") == 1
(folder / "viewer.html").write_text(
    template.replace(
        "__DATA__",
        json.dumps(data, allow_nan=False, separators=(",", ":")).replace(
            "<", r"\u003c"
        ),
    )
)
