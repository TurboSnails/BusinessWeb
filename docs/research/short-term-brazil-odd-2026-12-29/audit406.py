"""Replay without pandas using the two source extracts, daily histories and direct cost arithmetic."""

import csv
import gzip
import json
import sys
from collections import defaultdict, deque
from itertools import groupby
from math import isclose
from pathlib import Path
from statistics import fmean, median

HERE = Path(__file__).resolve().parent


def by_day(path):
    with path.open() as stream:
        for _, year in groupby(list_header(stream), lambda row: row[0][:4]):
            for day, items in groupby(sorted(year), lambda row: row[0]):
                rows = {}
                for d, s, kind, *vals in items:
                    assert s not in rows
                    rows[s] = (kind, *map(int, vals))
                yield day, rows


def list_header(stream):
    rows = csv.reader(stream)
    next(rows)
    return rows


def signals(path):
    hist = defaultdict(lambda: deque(maxlen=20))
    days = (path / "calendar.txt").read_text().splitlines()
    for i, ((day, reg), (day2, odd)) in enumerate(
        zip(by_day(path / "market.csv"), by_day(path / "odd.csv"), strict=True)
    ):
        assert days[i] == day == day2
        candidates = []
        for s in reg.keys() & odd.keys():
            k, op, hi, lo, end, q, v = reg[s]
            kk, t, n, w = odd[s]
            if k != kk:
                continue
            spread = w * q / (n * v) - 1
            h = hist[s]
            if (
                len(h) == 20
                and h[0][0] == i - 20
                and i < len(days) - 2
                and hi > lo
                and end >= 500
                and t >= 50
            ):
                _, old, cash, trades = zip(*h)
                amt = median(cash)
                if amt >= 500000000 and median(trades) >= 50:
                    score = round(spread - median(old), 12)
                    candidates.append((s, score, k, end / op, amt))
            h.append((i, spread, v, t))
        for sign, rule in [(1, "E1"), (-1, "E2")]:
            picks = sorted(
                (a for a in candidates if sign * a[1] >= 0.005),
                key=lambda a: (-abs(a[1]), a[0]),
            )[:5]
            rest = {s: (k, r, v) for s, x, k, r, v in candidates if abs(x) < 0.001}
            for s, x, k, r, v in picks:
                options = [
                    (round(abs(r - ret), 14), max(v / c, c / v), code)
                    for code, (kind, ret, c) in rest.items()
                    if k == kind
                    and abs(r - ret) <= 0.01 + 1e-14
                    and max(v / c, c / v) <= 3
                ]
                ref = min(options)[2] if options else ""
                rest.pop(ref, None)
                yield (day, rule, s, ref)
    assert i == len(days) - 1


def replay(work):
    with gzip.open(HERE / "pairs.csv.gz", "rt") as f:
        recorded = [
            (x["day"], x["rule"], x["security"], x["control"])
            for x in csv.DictReader(f)
        ]
    for actual, expected in zip(signals(work), recorded, strict=True):
        assert actual == expected, (actual, expected)
    orders = defaultdict(list)
    for d, k, s, c in recorded:
        if c:
            orders[d].append((k, s, c))
    daily = defaultdict(lambda: defaultdict(list))
    prev = None
    for d, book in by_day(work / "market.csv"):

        def profit(s, cost, book=book):
            if s not in book:
                return 0
            _, buy, hi, lo, sell, *_ = book[s]
            if hi == lo:
                return 0
            return (sell * (10000 - cost) - buy * (10000 + cost)) / (
                buy * (10000 + cost)
            )

        for k, s, c in orders[prev]:
            daily[k][d].append(profit(s, 15) - profit(c, 0))
        prev = d
    results = json.loads((HERE / "results.json").read_text())
    for k, b in daily.items():
        a = results["rules"][k]["main"]
        mean = fmean(fmean(v) for v in b.values())
        assert len(b) == a["days"] and isclose(mean, a["diff"], abs_tol=1e-12)
        print(k, len(b), mean * 10000)
    print("orders", len(recorded))


if __name__ == "__main__":
    replay(Path(sys.argv[1]))
