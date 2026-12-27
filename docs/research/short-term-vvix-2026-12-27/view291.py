"""Bundle only the fields needed for offline exploration."""

import gzip
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def build():
    raw = json.loads(gzip.decompress((ROOT / "trades.json.gz").read_bytes()))
    days = raw["days"]

    def pack(r):
        return [
            r["signal"],
            r["buy"],
            r["sell"],
            [days[i] for i in r["peers"]],
            *[round(r[k], 6) for k in ("net", "control", "diff")],
            round(r["equity"], 6) if "equity" in r else None,
        ]

    data = {k: [pack(r) for r in rows] for k, rows in raw["events"].items()}
    html = (
        (ROOT / "viewer.tpl")
        .read_text()
        .replace("__EVENTS__", json.dumps(data, separators=(",", ":")))
    )
    (ROOT / "viewer.html").write_text(html)


if __name__ == "__main__":
    build()
