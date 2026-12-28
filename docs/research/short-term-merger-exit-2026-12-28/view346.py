"""Build the self-contained comparison from the frozen account results."""

import json
from pathlib import Path

root = Path(__file__).resolve().parent
tests = json.loads((root / "results.json").read_text())["tests"]
cases = {k: v["cases"] for k, v in tests.items()}
tpl = (root / "viewer.tpl").read_text()
assert tpl.count("__DATA__") == 1
(root / "viewer.html").write_text(
    tpl.replace("__DATA__", json.dumps(cases, separators=(",", ":"), allow_nan=False))
)
