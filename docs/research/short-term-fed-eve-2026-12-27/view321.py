"""Render an offline comparison from the frozen event records."""

import gzip
import json
from pathlib import Path

here = Path(__file__).resolve().parent
src = json.loads(gzip.decompress((here / "nights.json.gz").read_bytes()))
fields = ("date", "net", "gross", "stress", "A", "B", "bls")
data = {
    k: [{f: r[f] for f in fields} for r in v["meetings"] if r["sep"]]
    for k, v in src.items()
}
page = (here / "viewer.tpl").read_text()
assert page.count("__EVENTS__") == 1
(here / "viewer.html").write_text(
    page.replace("__EVENTS__", json.dumps(data, separators=(",", ":"), allow_nan=False))
)
