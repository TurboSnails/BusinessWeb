"""Replay forecasts, signed cash flows and orders directly from archived bar records."""

import csv
import gzip
import json
import math
from collections import defaultdict
from datetime import datetime
from pathlib import Path

HERE = Path(__file__).resolve().parent
OLD = HERE.parent / "short-term-funding-2026-12-27"
H = 3600000
D = 24 * H


def ms(text):
    return int(
        (datetime.fromisoformat(text) - datetime(1970, 1, 1)).total_seconds() * 1000
    )


def rows(name):
    with gzip.open(HERE / (name + ".csv.gz"), "rt") as f:
        yield from csv.DictReader(f)


def check(a, b, tol=1e-10):
    assert math.isclose(float(a), float(b), rel_tol=1e-10, abs_tol=tol), (a, b)


def replay():
    marks = {}
    rates = {}
    highs = {}
    with gzip.open(OLD / "bars.csv.gz", "rt") as f:
        for c, k, t, a, b in csv.reader(f):
            t = int(t)
            if k == "rate":
                rates[c, round(t / (8 * H)) * 8 * H] = float(b)
            if k == "mark":
                marks[c, t] = float(a)
                highs[c + "P", t] = float(b)
    for r in json.loads((OLD / "repairs.json").read_text()):
        for t, m, h in r["hours"]:
            c = r["url"].split("markPriceKlines/")[1][:3]
            marks[c, t] = float(m)
            highs[c + "P", t] = float(h)
    for label in ["mark", "repaired"]:
        for r in rows(label):
            key = r["coin"] + "Q", ms(r["t"])
            assert key not in highs
            highs[key] = float(r["high"])
    tape = {}
    for k, n in [("Q", "delivery"), ("P", "perp")]:
        for r in rows(n):
            tape[r["coin"] + k, ms(r["t"])] = (
                float(r["amount"]),
                float(r["volume"]),
                ms(r["expiry"]),
            )
    totals = defaultdict(int)
    trades = defaultdict(list)
    for r in rows("events"):
        key = r["rule"]
        c = key[:3]
        h = int(r["hour"])
        day = ms(r["day"])
        end = ms(r["expiry"])
        assert day + 10 * D < end
        p = day + 16 * H
        start = day + h * H
        long = c + ("P" if key.endswith("Q") else "Q")

        def quote(k, t, count=1, end=end):
            a, v, e = zip(*(tape[k, t + j * 300000] for j in range(count)), strict=True)
            assert all(v == end for v in e)
            return sum(a) / sum(v) if sum(v) else None

        mid = p + H // 2
        basis = quote(key, mid, 5) / quote(long, mid, 5) - 1
        if key.endswith("P"):
            basis = -basis / (1 + basis)
        past = sum(rates[c, day + i * 8 * H] for i in range(3))
        days = (end + 8 * H - day - 17 * H) / D
        score = 10 * (basis / days - past)
        active = score > 0.0026 if key.endswith("Q") else score < -0.0026
        check(score, r["forecast"])
        assert active == (r["active"] == "True")
        totals["windows"] += 1
        if not quote(key, start) or not quote(long, start):
            assert r["missIn"] == "True"
            continue
        stop = start + 10 * D
        if not quote(key, stop) or not quote(long, stop):
            assert r["missOut"] == "True"
            if not active:
                continue
            while not quote(key, stop) or not quote(long, stop):
                stop += H
        short_in, short_out = quote(key, start), quote(key, stop)
        long_in, long_out = quote(long, start), quote(long, stop)
        funding = [
            marks[c, t] * rates[c, t] for t in range(day + D, day + 11 * D, 8 * H)
        ]
        assert len(funding) == 30
        fund = sum(funding) * (1 if key.endswith("P") else -1)
        gross = short_in - short_out + long_out - long_in + fund
        fee = sum([short_in, short_out, long_in, long_out]) * 0.00065
        check(fund, r["fund"], 1e-8)
        check(marks[c, p], r["mark"])
        check((gross - fee) * 0.35 / marks[c, p], r["net"])
        check((gross - 2 * fee) * 0.35 / marks[c, p], r["double"])
        totals["priced"] += 1
        if active:
            high = max(highs[key, t] for t in range(start, stop + H, H))
            check(high, r["hi"])
            for mode in ["normal", "double"] if h == 17 else ["delay"]:
                trades[key, mode].append((day, r["day"], marks[c, p], gross, fee))
    orders = defaultdict(list)
    for r in rows("orders"):
        orders[r["rule"], r["mode"]].append(r)
    assert len(orders) == len(trades) == 12
    results = json.loads((HERE / "results.json").read_text())
    for (key, mode), items in trades.items():
        nav = 10000
        pos = 0
        last = -1
        for t, date, mark, gross, fee in items:
            if t <= last:
                continue
            qty = int(nav * 0.35 * 1000 / mark) / 1000
            nav += qty * (gross - fee * (2 if mode == "double" else 1))
            actual = orders[key, mode][pos]
            assert actual["day"] == date
            check(qty, actual["qty"])
            check(nav, actual["nav"])
            last = t + 10 * D
            pos += 1
            totals["orders"] += 1
        assert pos == len(orders[key, mode])
        check(nav - 1e4, results[key]["accounts"][mode]["profit"], 1e-7)
    return dict(totals)


if __name__ == "__main__":
    a = replay()
    print(a)
    (HERE / "audit.json").write_text(json.dumps(a, indent=2) + "\n")
