"""A self-contained contribution and order explorer."""

import gzip
import json
from pathlib import Path

BASE = Path(__file__).resolve().parent


def rows(filename):
    return json.loads(gzip.decompress((BASE / filename).read_bytes()))


def build():
    orders = rows("orders.json.gz")
    accts = rows("accounts.json.gz")
    data = []
    for r in orders:
        t = r["primary"][r["code"]]
        data.append(
            [
                r[k]
                for k in [
                    "id",
                    "name",
                    "code",
                    "stage",
                    "entry",
                    "near",
                    "net",
                    "diffB",
                    "start",
                    "end",
                    "price",
                    "close",
                    "available",
                    "B",
                    "path",
                    "corrected",
                ]
            ]
            + [t.get(k) for k in ("buy", "sell", "end", "status")]
        )
    out = {
        "data": data,
        "cash": {
            rule: {z["id"]: z["pnl"] - z["carry"] for z in rec["orders"]}
            for rule, rec in accts.items()
        },
    }
    template = (BASE / "viewer.tpl").read_text()
    (BASE / "viewer.html").write_text(
        template.replace(
            "__DATA__",
            json.dumps(out, ensure_ascii=False, allow_nan=False, separators=(",", ":")),
        )
    )


if __name__ == "__main__":
    build()
