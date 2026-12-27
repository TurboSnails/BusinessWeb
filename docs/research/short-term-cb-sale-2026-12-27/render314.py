import gzip
import json
from pathlib import Path

root = Path(__file__).resolve().parent
rows = json.loads(gzip.decompress((root / "orders.json.gz").read_bytes()))
packed = []
for r in rows:
    v = {
        k: r[k] for k in ["code", "name", "day", "end", "px", "weight", "diff", "rate"]
    }
    v["low"] = r["checks"].get("60", {}).get("delta")
    packed.append(v)
(root / "viewer.html").write_text(
    (root / "viewer.tpl")
    .read_text()
    .replace(
        "__DATA__",
        json.dumps(packed, ensure_ascii=False, separators=(",", ":")).replace(
            "<", "\\u003c"
        ),
    )
)
