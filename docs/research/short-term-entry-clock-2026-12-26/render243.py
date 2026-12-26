"""Offline entry price and timing viewer of all intention-to-treat records."""

import json

import pandas as pd

from run243 import safe
from tape243 import CLOCK, HERE, archive, parse


def data():
    out = json.loads((HERE / "results.json").read_text())
    x = pd.read_csv(
        HERE / "events.csv.gz", dtype={"code": str}, float_precision="round_trip"
    )
    keep = [
        "book",
        "code",
        "day",
        "buy",
        "op",
        "ref",
        "cap",
        "c5",
        "vwap5",
        "x_vwap",
        "x_low",
        "x_high",
        "O_qty",
        "O_main",
        *[k + p for k in "NSR" for p in ("", "_qty", "_main", "_state")],
    ]
    out["rows"] = x.sort_values(["buy", "code"])[keep].to_dict("records")
    out["bars"] = {}
    for code, t, b, rows in archive():
        bars = parse(rows, b)
        out["bars"][code + "_" + b] = [
            list(bars[q][:4]) if bars.get(q) and min(bars[q][:4]) > 0 else None
            for q in CLOCK[:12]
        ]
    return out


if __name__ == "__main__":
    d = data()
    for row in d["rows"]:
        for k in row:
            row[k] = safe(row[k])
    payload = json.dumps(d, allow_nan=False, separators=(",", ":"))
    (HERE / "viewer.html").write_text(
        (HERE / "viewer.template").read_text().replace("__DATA__", payload)
    )
