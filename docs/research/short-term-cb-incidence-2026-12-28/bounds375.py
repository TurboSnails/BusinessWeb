"""Check the Monte Carlo sign with integer-weighted enumeration and worst-case tails."""

import csv
import json
from decimal import Decimal
from fractions import Fraction
from itertools import combinations
from math import comb
from pathlib import Path

HERE = Path(__file__).resolve().parent
YUAN = 10**7
RESERVE = 1000 * YUAN
PORTFOLIOS = comb(1500, 10)
MODES = {"reserve": (15, 20, 10), "cost": (65, 40, 10), "discount": (15, 20, 9)}


def value(combo, terms):
    # Inputs ordered by subscription date and code, proceeds available strictly after listing.
    bps, interest, tenths = terms
    cash = RESERVE
    charge = 365
    pending = []
    for sub, listed, opening, extra in combo:
        if pending:
            cash += sum(receipt for day, receipt in pending if day < sub)
            pending = [x for x in pending if x[0] >= sub]
        if cash >= RESERVE:
            cash -= RESERVE
            pending.append((listed, opening * tenths * (10000 - bps) - 5 * YUAN))
            charge += extra
    return (
        365 * (cash + sum(x[1] for x in pending) - RESERVE) - interest * YUAN * charge
    )


def exact_band(rows, depth=5):
    assert len({v["slot"] for v in rows}) == len(rows)
    ordered = sorted(rows, key=lambda v: (v["sub"], v["code"]))
    calendar = [
        (v["sub"], v["listing"], int(Decimal(v["opening"]) * 1000), int(v["beyond"]))
        for v in ordered
    ]
    n = len(calendar)
    assert all(0 < op <= 200000 and 0 <= extra <= 365 for _, _, op, extra in calendar)
    total = {k: 0 for k in MODES}
    negative = {k: 0 for k in MODES}
    evaluated = mass = 0
    for size in range(min(depth, n, 10) + 1):
        weight = comb(1500 - n, 10 - size)
        for combo in combinations(calendar, size):
            evaluated += 1
            mass += weight
            for k, params in MODES.items():
                x = value(combo, params)
                total[k] += weight * x
                if x < 0:
                    negative[k] += weight
    tail = PORTFOLIOS - mass
    assert tail == sum(
        comb(n, j) * comb(1500 - n, 10 - j) for j in range(depth + 1, 11)
    )
    out = {"combinations": evaluated, "tail": float(Fraction(tail, PORTFOLIOS))}
    for k in MODES:
        # At most 10 subscriptions. Per event absolute cash change <= 1005,
        # plus at most 11 years of interest at 40 yuan per year including the base charge.
        delta = tail * 11000 * 365 * YUAN
        out[k] = {
            "net": [
                float(Fraction(total[k] + d, PORTFOLIOS * 365 * YUAN))
                for d in (-delta, delta)
            ],
            "loss": [float(Fraction(negative[k] + d, PORTFOLIOS)) for d in (0, tail)],
        }
    return out


if __name__ == "__main__":
    with (HERE / "events.csv").open() as f:
        events = list(csv.DictReader(f))
    results = {
        str(y): exact_band(
            [v for v in events if v["year"] == str(y) and v["status"] == "eligible"],
            depth=6 if y == 2019 else 5,
        )
        for y in range(2019, 2023)
    }
    overall = {
        k: {
            field: [sum(r[k][field][j] for r in results.values()) / 4 for j in range(2)]
            for field in ("net", "loss")
        }
        for k in MODES
    }
    (HERE / "bounds.json").write_text(
        json.dumps({"years": results, "overall": overall}, indent=2) + "\n"
    )
    print(overall)
