"""Embed only date and money fields, including the fixed-size replay."""

import csv
import gzip
import json
from collections import defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent


def row(t):
    return [
        t["day"],
        t["exit"],
        round(float(t["pnl"]), 8),
        round(float(t["charged"]), 8),
    ]


def render():
    data = defaultdict(lambda: defaultdict(list))
    with gzip.open(HERE / "orders.csv.gz", "rt") as f:
        for r in csv.DictReader(f):
            data[r["coin"]][r["mode"]].append(row(r))
    for c, a in json.loads((HERE / "audit.json").read_text()).items():
        data[c]["cap"] = [row(r) for r in a["orders"]]
    return (
        (HERE / "viewer.tpl")
        .read_text()
        .replace("__ROWS__", json.dumps(data, separators=(",", ":")))
    )


if __name__ == "__main__":
    (HERE / "viewer.html").write_text(render())
