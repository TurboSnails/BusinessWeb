"""Embed rounded scatter coordinates. Ranks and tables use unrounded values."""

import csv
import gzip
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent


def read(name):
    return json.loads((HERE / f"{name}.json").read_text())


def run():
    results = read("results")
    runs = read("audit")
    grouped = read("grouped")
    out = {}
    for code, r in results.items():
        parts = runs[code]["runs"]
        out[code] = {
            "accounts": r["accounts"],
            "weight": r["total"]["weight"],
            "trades": r["trades"],
            "cashDays": r["cashDays"],
            "runs": len(parts),
            "best": max(parts, key=lambda a: a["log"]),
            "random": r["random"],
            "grouped": grouped[code],
        }
    for key, label in [("random", "draws"), ("grouped", "grouped")]:
        with gzip.open(HERE / f"{label}.csv.gz", "rt") as file:
            for row in csv.DictReader(file):
                s = out[row["code"]][key]
                s.setdefault("x", []).append(round(float(row["end"]) / 1000, 2))
                s.setdefault("y", []).append(round(-float(row["dd"]) * 10, 1))
        assert all(len(s[key]["x"]) == len(s[key]["y"]) == 9999 for s in out.values())
    data = json.dumps(out, separators=(",", ":"), allow_nan=False).replace(
        "<", "\\u003c"
    )
    (HERE / "viewer.html").write_text(
        (HERE / "viewer.tpl").read_text().replace("__DATA__", data)
    )


if __name__ == "__main__":
    run()
