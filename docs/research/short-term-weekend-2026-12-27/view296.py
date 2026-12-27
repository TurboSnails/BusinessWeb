"""Build the standalone chart from account observations, preserving the stop."""

import csv
import gzip
import json
from datetime import date, timedelta
from pathlib import Path

HERE = Path(__file__).resolve().parent


def render():
    data = json.loads((HERE / "results.json").read_text())["tests"]
    out = {
        k: {
            "avg": round(r["A"]["mean"], 2),
            "mid": round(r["mid"], 2),
            "stop": r["account"]["stop"],
            "points": [],
        }
        for k, r in data.items()
    }
    with gzip.open(HERE / "trades.csv.gz", "rt") as f:
        for r in csv.DictReader(f):
            d = date.fromisoformat(r["friday"])
            out[r["rule"]]["points"].append(
                [
                    str(d),
                    str(d + timedelta(days=3)),
                    *[round(float(r[key]), 2) for key in ["delta", "nav", "base", "A"]],
                    int(r["qty"]),
                ]
            )
    tpl = (HERE / "viewer.tpl").read_text()
    (HERE / "viewer.html").write_text(
        tpl.replace("__DATA__", json.dumps(out, separators=(",", ":")))
    )


if __name__ == "__main__":
    render()
