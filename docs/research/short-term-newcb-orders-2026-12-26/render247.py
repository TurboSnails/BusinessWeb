"""Render an offline comparison of all prequalified tickets."""

import csv
import json
from pathlib import Path

here = Path(__file__).resolve().parent


def rows(name):
    with (here / name).open() as stream:
        return list(csv.DictReader(stream))


nav = {}
for x in rows("nav.csv"):
    nav.setdefault(x["sample"] + x["bps"] + x["mode"], []).append(
        round(float(x["equity"]) / 10000, 3)
    )
prices = {x["code"]: x for x in rows("legs.csv") if x["leg"] == "0"}
orders = [
    x for x in rows("pnl.csv") if x["eligible"] == "True" and x["sample"] == "all"
]
data = [
    nav,
    prices,
    orders,
    json.loads((here / "results.json").read_text())["accounts"],
]
(here / "viewer.html").write_text(
    (here / "viewer.template")
    .read_text()
    .replace("__DATA__", json.dumps(data, separators=(",", ":")))
)
