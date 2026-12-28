"""Post-hoc timing decomposition, holding the number of skips per year fixed."""

import gzip
import json
import math
from itertools import groupby
from pathlib import Path
from statistics import mean

HERE = Path(__file__).resolve().parent


def rotated(year):
    active = [not r["high"] for r in year]
    prices = [1 - r["gain"] / 100 for r in year]
    return [
        math.prod(g for j, g in enumerate(prices) if active[(j - offset) % len(year)])
        for offset in range(len(year))
    ]


def decompose(rows, expected, code):
    out = []
    for j, baseline in enumerate(expected):
        day = ""
        actual = []
        for r in rows[j::6]:
            if r["status"] == "cash" or r["date"] < day:
                continue
            day = r["exit"]
            actual.append(r)
            if r["status"] == "marked":
                break
        assert len(actual) == baseline["n"]
        years = [
            rotated(list(group))
            for _, group in groupby(actual, key=lambda r: r["date"][:4])
        ]
        regular = math.prod(v[0] for v in years)
        assert abs(100 * (regular - 1) - baseline["rule"]) < 1e-9
        avg = math.prod(map(mean, years))
        first, last = actual[0], actual[-1]
        factor = (
            4
            if code == "159941" and first["entry"] <= "2022-07-04" < last["exit"]
            else 1
        )
        hold = last["sell"] * factor * 999 / (first["buy"] * 1001)
        out.append(
            {
                "start": baseline["start"],
                "first": first["entry"],
                "end": last["exit"],
                "marked": baseline["marked"],
                "hold": (hold - 1) * 100,
                "shift": (avg - 1) * 100,
                "timing": (regular - avg) * 100,
                "vsHold": (regular - hold) * 100,
            }
        )
    return out


if __name__ == "__main__":
    events = json.loads(gzip.decompress((HERE / "events.json.gz").read_bytes()))
    tests = json.loads((HERE / "results.json").read_text())
    results = {c: decompose(rows, tests[c]["phases"], c) for c, rows in events.items()}
    for c, t in results.items():
        r = [q for q in t if not q["marked"]]
        print(
            c,
            len(r),
            sum(q["timing"] > 0 for q in r),
            sum(q["vsHold"] > 0 for q in r),
            *[
                round(mean(q[k] for q in r), 3)
                for k in ["shift", "timing", "hold", "vsHold"]
            ],
        )
    (HERE / "timing.json").write_text(json.dumps(results, indent=2) + "\n")
