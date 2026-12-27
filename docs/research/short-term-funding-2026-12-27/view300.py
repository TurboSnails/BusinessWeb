"""Offline annual attribution view with fixed-size one-leg stress diagnostics."""

import csv
import gzip
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent


def render():
    out = json.loads((HERE / "results.json").read_text())["tests"]
    audit = json.loads((HERE / "audit.json").read_text())
    with gzip.open(HERE / "orders.csv.gz", "rt") as f:
        orders = list(csv.DictReader(f))
    data = {}
    for k, row in out.items():
        a = audit[k]
        years = []
        for year in range(2020, 2027):
            b = a["years"].get(str(year))
            if not b:
                years.append([0, 0, 0, 0, 0])
                continue
            assert b["n"] == b["lateCount"]
            double = sum(
                float(z["pnl"])
                for z in orders
                if z["mode"] == "double"
                and z["rule"] == k
                and z["date"].startswith(str(year))
            )
            years.append([b["n"], b["pnl"], b["plusCost"], double, b["latePnl"]])
        data[k] = {
            "years": years,
            "last": a["last"],
            "net": row["net"]["mean"],
            "n": row["base"]["n"],
            "dd": a["fiveMinDrawdown"],
            "watch": row["watch"],
            "miss": a["missing"],
        }
    (HERE / "viewer.html").write_text(
        (HERE / "viewer.tpl")
        .read_text()
        .replace("__DATA__", json.dumps(data, separators=(",", ":")))
    )


if __name__ == "__main__":
    render()
