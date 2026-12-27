"""Separately reconstruct every order, amount, fee and side from archived quotes."""

import csv
import gzip
import json
import math
from collections import defaultdict
from pathlib import Path
from statistics import mean

P = Path(__file__).resolve().parent


def run():
    with gzip.open(
        P.parent / "short-term-futures-basis-2026-12-26/contracts.csv.gz", "rt"
    ) as f:
        book = {}
        for r in csv.DictReader(f):
            if "20190415" <= r["day"] <= "20250630":
                book.setdefault(r["day"], {})[r["code"]] = r
    raw = json.loads(gzip.decompress((P / "bars.json.gz").read_bytes()))
    with gzip.open(P / "orders.csv.gz", "rt") as f:
        orders = {(r["day"], r["key"]): r for r in csv.DictReader(f)}
    results = json.loads((P / "results.json").read_text())["tests"]

    def compare(x, y):
        assert math.isclose(x, float(y), abs_tol=1e-7), (x, y)

    trace = defaultdict(list)
    cal = sorted(book)
    n = 0
    for index, day in enumerate(cal):
        if day < "20190422":
            continue
        for prefix, k in [("IC", 200), ("IF", 300)]:
            prev = book[cal[index - 1]]
            codes = sorted(
                c for c in prev if c[:2] == prefix and int(c[-4:]) > int(day[2:6])
            )
            code = max(codes, key=lambda c: int(prev[c]["volume"]))
            r = prev[code]
            assert int(r["volume"]) >= 1000 and float(r["settle"]) * k <= 3e6
            tape = raw[code + "-" + day]
            assert [tape[i][0] for i in [5, 36, 40, 42, 46]] == [
                "09:55",
                "14:00",
                "14:20",
                "14:30",
                "14:50",
            ]
            to_int = lambda p: round(float(p) * 10)
            x, y = to_int(tape[5][4]), to_int(r["close"])
            step = x - y
            limit = to_int(r["settle"])
            if step == 0:
                continue
            for rule in ("T", "R", "TS", "RS"):
                if rule.endswith("S") and abs(step) * 100 < y:
                    continue
                key = prefix + "_" + rule
                out = orders.pop((day, key))
                side = 1 if (step > 0) == rule.startswith("T") else -1
                assert out["code"] == code and side == int(out["direction"])
                for delay in [0, 1]:
                    a, b = (to_int(tape[q + delay][1]) for q in (42, 46))
                    traded = 200 * side * (a - limit) < 19 * limit
                    blocked = traded and 200 * side * (limit - b) >= 19 * limit
                    assert str(blocked) == out["lateBlocked" if delay else "blocked"]
                    # Price in tenths, notional in yuan, fees in fen.
                    stake = a * k // 10
                    fees = (stake + 50) // 100 + (
                        b * k // 10 * (422 if day < "20230320" else 307) + 5000
                    ) // 10000
                    profit = side * (b - a) * k * 10 - fees - 80 * k if traded else 0
                    net = profit * 100 / stake
                    compare(net, out["late" if delay else "net"])
                    if not delay:
                        compare(profit / 100, out["pnl"])
                        assert str(traded) == out["fill"]
                        trace[key].append((day, net, profit, side))
                        n += 1
    assert not orders
    report = {}
    for key, items in trace.items():
        r = results[key]
        assert r["n"] == len(items)
        compare(3e6 + sum(i[2] for i in items) / 100, r["end"])
        compare(mean(i[1] for i in items), r["means"]["net"])
        compare(mean(sorted(i[1] for i in items)[:-10]), r["trim"])
        post = [i for i in items if i[0] >= "20230320"]
        top = max(post, key=lambda i: i[1])
        report[key] = {
            "postN": len(post),
            "topDay": top[0],
            "topBP": top[1],
            "topPnl": top[2] / 100,
            "postPnl": sum(i[2] for i in post) / 100,
            "exTop": mean(i[1] for i in post if i != top),
            "exThree": mean(sorted(i[1] for i in post)[:-3]),
        }
    return {"orders": n, "cases": report}


if __name__ == "__main__":
    v = run()
    print(v["orders"], v["cases"]["IF_TS"])
    (P / "audit.json").write_text(json.dumps(v, indent=2) + "\n")
