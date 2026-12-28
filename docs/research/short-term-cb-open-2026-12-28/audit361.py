"""Separate price/cash arithmetic and backward cumulative probability recursion."""

import csv
import gzip
import json
from datetime import date
from decimal import ROUND_CEILING, ROUND_FLOOR, Decimal
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
PARENT = HERE.parent
BUDGET = PARENT / "short-term-cb-budget-2026-12-28"
SALE = PARENT / "short-term-cb-sale-2026-12-27"
PRIMARY = PARENT / "short-term-cb-lottery-2026-12-28"


def read(p):
    return json.loads(
        gzip.decompress(p.read_bytes()) if p.suffix == ".gz" else p.read_bytes()
    )


def cdf(terms, fee, rounding):
    # For each integer threshold b use F(b) = sum_j p_j F_prev(b - cash_j).
    options = [
        [
            (int((v * i * 100).to_integral_value(rounding=rounding)), n / sum(m))
            for i, n in enumerate(m)
        ]
        for v, m in terms
    ]
    target = 100 * fee * len(options)
    extent = target + sum(-min(t[0] for t in x) for x in options)
    y = np.ones(extent + 1)
    y[0] = 0
    for block in sorted(options, key=lambda opt: opt[-1][0], reverse=True):
        smallest = min(t[0] for t in block)
        extent += smallest
        n = extent + 1
        next_cdf = np.zeros(n)
        for cash, p in block:
            if cash >= n:
                continue
            start = max(cash, 0)
            next_cdf[start:] += p * y[start - cash : n - cash]
        y = next_cdf
    assert len(y) == target + 1
    return float(y[target])


def audit():
    prices = read(HERE / "prices.json")
    report = read(HERE / "results.json")
    sina = read(HERE / "daily.json")
    qq = read(SALE / "checks.json.gz")["checks"]
    fallback = read(SALE / "raw.json.gz")
    probs = read(BUDGET / "blocks.json")
    blocks = read(PRIMARY / "blocks.json.gz")
    with (BUDGET / "issues.csv").open() as f:
        data = list(csv.DictReader(f))
    with (PRIMARY / "issues.csv").open() as f:
        primary = {r["code"]: r for r in csv.DictReader(f)}
    gap = 0
    count = 0
    records = []
    for i, (r, p) in enumerate(zip(data, prices, strict=True)):
        code = r["code"]
        assert code == p["code"] and probs["1000"][i] == blocks[code]["starts"]
        original = fallback.get(code, qq[code].get("qq"))[1]
        pay = date.fromisoformat(r["pay"])
        g = {}
        for j, key in enumerate(["low", "late"]):
            d, o, _c, _h, l, _v = original[j][:6]
            assert p["days"][j]["date"] == d
            new = [q for q in sina.get(code, {}).get("days", []) if q["day"] == d]
            low = min([Decimal(l)] + [Decimal(str(q["low"])) for q in new])
            n = (date.fromisoformat(d) - pay).days
            cost = Decimal(n) * 20 / 365 + 1000
            rev = low * 10
            g[key] = rev * Decimal("0.9985") - cost
            if not j:
                g["open"] = Decimal(o) * Decimal("9.985") - cost
            if j == 0 or g[key] < g["worst"]:
                g["worst"] = g[key]
                g["stress"] = rev * Decimal("0.9935") - cost
            count += 1
        for name, value in g.items():
            assert abs(value - Decimal(p["gain"][name]) / 365000000) < Decimal("1e-20")
        ratio = Decimal(primary[code]["wins"]) / Decimal(primary[code]["units"])
        records.append((g, ratio))
    nchecks = 0
    for key, w in [("full", 1000), ("half", 500), ("small", 100), ("large", 100)]:
        for y, res in report["groups"][key].items():
            ix = [
                i
                for i, r in enumerate(data)
                if (y == "all" or y == r["sub"][:4])
                and (key != "large" or int(r["face"]) >= 10**9)
            ]
            assert len(ix) == res["n"]
            for mode, stats in res["modes"].items():
                net = sum(records[i][0][mode] * w * records[i][1] for i in ix)
                assert abs(float(net) - stats["net"]) < 1e-8
                terms = [(records[i][0][mode], probs[str(w)][i]) for i in ix]
                for fee in (0, 1):
                    for j, rounding in enumerate([ROUND_CEILING, ROUND_FLOOR]):
                        x = cdf(terms, fee, rounding)
                        gap = max(gap, abs(stats["loss"][str(fee)][j] - x))
                        nchecks += 1
    assert gap < 1e-11
    return {
        "issues": len(records),
        "days": count,
        "boundsChecked": nchecks,
        "maxAbsError": gap,
        "references": sum(float(r["expected"]) for r in primary.values()),
    }


if __name__ == "__main__":
    result = audit()
    print(result)
    (HERE / "audit.json").write_text(json.dumps(result, indent=2) + "\n")
