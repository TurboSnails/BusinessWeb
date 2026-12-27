import csv
import gzip
import json
from pathlib import Path

p = Path(__file__).resolve().parent
d = {}
with gzip.open(p / "orders.csv.gz", "rt") as stream:
    for row in csv.DictReader(stream):
        fields = [
            "bin_cash",
            "by_cash",
            "total",
            "fund",
            "price",
            "cost",
            "net",
            "spread",
            "qty",
            "participation",
        ]
        d.setdefault(row["coin"] + row["mode"], []).append(
            [
                row["day"],
                row["exit"],
                row["short"],
                *[round(float(row[k]), 8) for k in fields],
            ]
        )
(p / "viewer.html").write_text(
    (p / "viewer.tpl")
    .read_text()
    .replace("__ORDERS__", json.dumps(d, separators=(",", ":")))
)
