"""Rebuild trades using date strings and integer cents, without importing the study."""

import csv
import gzip
import json
import math
from collections import defaultdict
from datetime import datetime, timedelta
from decimal import Decimal
from pathlib import Path
from statistics import mean

BASE = Path(__file__).resolve().parent


def cents(px):
    n = Decimal(px) * 100
    assert n == int(n)
    return int(n)


def run():
    table = json.loads(gzip.decompress((BASE / "daily.json.gz").read_bytes()))
    dates = sorted(table)
    assert dates[0] == "20151231" and dates[-1] == "20250630"
    tape = json.loads(gzip.decompress((BASE / "bars.json.gz").read_bytes()))
    with gzip.open(BASE / "orders.csv.gz", "rt") as f:
        rows = list(csv.DictReader(f))
    orders = {(r["day"], r["key"]): r for r in rows}
    assert len(orders) == len(rows)
    stats = json.loads((BASE / "results.json").read_text())["tests"]
    pnl = defaultdict(list)
    days = fridays = 0
    for i, day in enumerate(dates[1:]):
        dt = datetime.strptime(day, "%Y%m%d")
        prevday = dt - timedelta(days=3 if dt.weekday() == 0 else 1)
        prev = prevday.strftime("%Y%m%d")
        if prev != dates[i] or "20200203" <= day <= "20200506":
            continue
        days += 1
        fridays += int(dt.weekday() == 0)
        # First June or December at least two calendar months ahead.
        suffix = next(
            f"{y % 100:02}{m:02}"
            for y in range(dt.year, dt.year + 2)
            for m in (6, 12)
            if (y - dt.year) * 12 + m - dt.month >= 2
        )
        for spec, mult in [("AU", 1000), ("AG", 15)]:
            c = spec + suffix
            q = {r[0]: r[1:] for r in tape[c + "-" + day]}
            prefix = dt.strftime("%Y-%m-%d 14:")
            for method, src in [
                ("S", c),
                ("X", ("AU" if spec == "AG" else "AG") + suffix),
            ]:
                if min(int(table[prev][name][4]) for name in [src, c]) < 1000:
                    continue
                sig = [
                    r
                    for r in tape[src + "-" + day]
                    if r[0].startswith(prevday.strftime("%Y-%m-%d 21:"))
                    and r[0][-2:] < "30"
                ]
                assert len(sig) == 6
                move = cents(sig[-1][4]) - cents(sig[0][1])
                if not move or min(float(sig[0][-1]), float(sig[-1][-1])) <= 0:
                    continue
                for strategy in ("T", "R"):
                    k = spec + "_" + method + strategy
                    row = orders.pop((day, k))
                    side = 1 if (strategy == "T") == (move > 0) else -1
                    assert (row["code"], row["source"], int(row["direction"])) == (
                        c,
                        src,
                        side,
                    )
                    for delay in [0, 5]:
                        buy, sell = (q[prefix + str(n + delay)] for n in (30, 50))
                        assert float(sell[-1]) > 0
                        x, y = [cents(r[0]) * mult for r in (buy, sell)]
                        cost = sum((p + 5000) // 10000 for p in (x, y))
                        slip = (
                            6000
                            if spec == "AG"
                            else 20000
                            if day < "20191210"
                            else 8000
                        )
                        profit = side * (y - x) - cost - slip if float(buy[-1]) else 0
                        bp = profit * 10000 / x
                        assert math.isclose(
                            bp, float(row["late" if delay else "net"]), abs_tol=1e-9
                        )
                        if delay == 0:
                            assert cents(row["pnl"]) == profit
                            pnl[k].append((day, bp, profit))
    assert not orders and pnl.keys() == stats.keys()
    tests = {}
    for k, a in pnl.items():
        level = peak = 300000000
        dd = 0
        for _, _, value in a:
            level += value
            peak = max(peak, level)
            dd = min(dd, level / peak - 1)
        r = stats[k]
        assert len(a) == r["n"] and abs(r["end"] - level / 100) < 0.001
        assert math.isclose(dd, r["dd"], abs_tol=1e-10)
        top = max(a, key=lambda z: z[1])
        tests[k] = {
            "net": mean(v[1] for v in a),
            "end": level / 100,
            "dd": dd,
            "top": top[0],
            "exBest": mean(v[1] for v in a if v != top),
        }
        assert math.isclose(tests[k]["net"], r["means"]["net"], abs_tol=1e-9)
    return {"matched": days, "friMon": fridays, "orders": len(rows), "tests": tests}


if __name__ == "__main__":
    result = run()
    print(result["orders"], result["matched"], result["friMon"])
    (BASE / "audit.json").write_text(json.dumps(result, indent=2) + "\n")
