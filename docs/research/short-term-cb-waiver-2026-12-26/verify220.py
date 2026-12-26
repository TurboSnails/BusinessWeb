"""Recompute the account using L-093's scalar snapshot decoder and recorded marks."""

import csv
import gzip
import json
import sys
from collections import defaultdict
from math import prod
from pathlib import Path
from statistics import mean

HERE = Path(__file__).resolve().parent
OLD = HERE.parent / "short-term-cb-decisions-2026-12-25"
sys.path.insert(0, str(HERE.parent / "cbond-double-low-2026-11-30"))
import itertools

from common_data import load_snapshot


def read(p):
    with gzip.open(p, "rt") as f:
        return json.load(f)


def main():
    original = read(OLD / "accounts.json.gz")["R5"]["primary"]
    orders = {
        v["id"]: v["primary"][v["code"]]
        for v in read(OLD / "orders.json.gz")
        if v["rule"] == "R5"
    }
    with gzip.open(HERE / "cash.csv.gz", "rt") as f:
        entries = {v["id"]: v for v in csv.DictReader(f)}
    dates = {}
    for k, rows in load_snapshot()["cb_daily"].items():
        dates[k] = {d: v for d, _, _, v, _ in rows}
    count = 0
    error = 0.0
    total = defaultdict(float)
    for r in original["orders"]:
        key = r["id"]
        item = entries[key]
        t = orders[key]
        assert len(t["marks"]) == 5 and t["end"] == r["end"]
        q = r["qty"]
        tape = [t["buy"], *t["marks"], t["sell"]]
        ratio = prod(b / a for a, b in itertools.pairwise(tape))
        paid = tape[0] * q
        fee = -0.0015 * paid * (1 + ratio)
        profit = paid * (ratio - 1) + fee
        assert abs(profit - r["pnl"]) < 1e-6
        assert abs(paid * 1.0015 - r["cost"]) < 1e-6
        parity = dates[r["code"]]
        day = max(d for d in parity if d < r["end"])
        assert day >= r["entry"]
        ratio_p = parity[day] / parity[r["entry"]]
        change = (tape[-2] / parity[day]) / (tape[1] / parity[r["entry"]]) - 1
        values = {
            "first": q * (tape[1] - tape[0]),
            "parity": q * tape[1] * (ratio_p - 1),
            "rerating": q * tape[1] * ratio_p * change,
            "lastgap": q * (tape[-1] - tape[-2]),
            "fee": fee,
        }
        for k, value in values.items():
            total[k] += value
            error = max(error, abs(float(item[k]) - value))
        count += 1
    assert count == len(entries) == 779 and error < 1e-6
    assert abs(sum(total.values()) - original["summary"]["profit"]) < 1e-5
    by_day = defaultdict(list)
    with (OLD / "events.csv").open() as f:
        for x in csv.DictReader(f):
            if x["rule"] == "R5":
                by_day[x["entry"]].append(float(x["net"]) - float(x["B_gross"]))
    score = mean(mean(x) for x in by_day.values())
    assert (
        abs(score - json.loads((HERE / "results.json").read_text())["all"]["excess"])
        < 1e-12
    )
    report = {
        "trades": count,
        "max_error": error,
        "total": total,
        "profit": sum(total.values()),
        "days": len(by_day),
        "delta": score,
    }
    (HERE / "verify.json").write_text(json.dumps(report, indent=2) + "\n")
    print(report)


if __name__ == "__main__":
    main()
