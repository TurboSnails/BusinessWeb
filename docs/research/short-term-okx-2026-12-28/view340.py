"""Static browser view of L-340 common dates and the original OKX book."""

import csv
import gzip
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent


def render():
    r = json.loads((HERE / "results.json").read_text())
    a = json.loads((HERE / "audit.json").read_text())
    with gzip.open(HERE / "orders.csv.gz", "rt") as f:
        orders = list(csv.DictReader(f))
    data = {}
    for c, g in r.items():
        book = [o for o in orders if o["coin"] == c and o["mode"] == "normal"]
        data[c] = {
            "venues": g["groups"],
            "matched": g["matched"],
            "base": g["base"],
            "ledger": a[c]["counts"],
            "years": {
                year: a[c]["annual"].get(year, {"signals": 0, "orders": 0, "net": 0})
                for year in g["annual"]
            },
            "full": g["accounts"]["normal"],
            "skipped": a[c]["skipped"],
            "dates": [o["day"] for o in book],
            "paths": {
                k: [float(o[k]) for o in book]
                for k in ["pnl", "after4", "lag", "worst", "proxy"]
            },
        }
    return (
        (HERE / "viewer.tpl")
        .read_text()
        .replace("__DATA__", json.dumps(data, allow_nan=False, separators=(",", ":")))
    )


if __name__ == "__main__":
    (HERE / "viewer.html").write_text(render())
