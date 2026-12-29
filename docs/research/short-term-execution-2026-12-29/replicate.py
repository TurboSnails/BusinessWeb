"""按持有账户历史新高划段，独立复核高点到最低点的减损率。"""
import csv
import gzip
import json
import math
import statistics
import sys
from datetime import date
from decimal import Decimal, ROUND_HALF_UP
from fractions import Fraction
from itertools import accumulate
from pathlib import Path


def read_paths(source):
    books = {name: {} for name in ("checked_hold", "checked_exit", "slip_hold", "slip_exit")}
    with gzip.open(source, "rt", encoding="utf-8-sig", newline="") as handle:
        for row in csv.DictReader(handle):
            if row["account"] not in books:
                continue
            book = books[row["account"]]
            day = date.fromisoformat(row["day"])
            cents = int((Decimal(row["equity"]) * 100).to_integral_value(rounding=ROUND_HALF_UP))
            if day in book or cents <= 0:
                raise ValueError((row["account"], day, cents))
            book[day] = cents

    dates = sorted(books["checked_hold"])
    if len(dates) != 1376 or dates[0] != date(2018, 2, 1) or dates[-1] != date(2023, 10, 9):
        raise ValueError("持有账户日期范围或数量不符")
    if any(sorted(book) != dates for book in books.values()):
        raise ValueError("账户日期不一致")
    if books["checked_hold"] != books["slip_hold"]:
        raise ValueError("两份持有账户金额不同")
    for book in books.values():
        book[date(2018, 1, 31)] = 100_000_000
    return books


def episodes(hold, sell):
    days = sorted(hold)
    values = [hold[d] for d in days]
    # 相邻两次触及历史最高值之间的所有严格水下日构成一段。末尾用虚拟边界截断。
    peaks = [i for i, top in enumerate(accumulate(values, max)) if values[i] == top]
    for p, stop in zip(peaks, peaks[1:] + [len(values)]):
        if stop == p + 1:
            continue
        t = min(range(p + 1, stop), key=values.__getitem__)
        benefit = (sell[days[t]] - values[t]) - (sell[days[p]] - values[p])
        yield days[p], Fraction(benefit, values[p])


def metrics(rows):
    returns = [r for _, r in rows]
    n = len(returns)
    annual = {}
    for day, r in rows:
        annual[day.year] = annual.get(day.year, 0) + r
    best = max(sorted(annual), key=annual.get)
    rest = [r for day, r in rows if day.year != best]
    avg = float(statistics.mean(returns))
    sd = statistics.pstdev(returns)
    return {
        "e.n": n, "e.days": n,
        "e.mean": avg, "e.median": float(statistics.median(returns)),
        "e.win_rate": sum(r > 0 for r in returns) / n,
        "e.worst": float(min(returns)),
        "e.t": avg * math.sqrt(n) / sd if n >= 10 and sd else None,
        "e.mean@half1": float(statistics.mean(returns[:n // 2])) if n > 1 else None,
        "e.mean@half2": float(statistics.mean(returns[n // 2:])),
        "e.mean@drop_best_year": float(statistics.mean(rest)) if rest else None,
    }


def main(folder, target):
    books = read_paths(folder / "nav.csv.gz")
    rows = list(episodes(books["checked_hold"], books["checked_exit"]))
    target.write_text(json.dumps(metrics(rows), allow_nan=False), encoding="utf-8")


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]))
