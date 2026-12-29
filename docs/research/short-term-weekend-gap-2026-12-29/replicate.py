"""Kraken 周末缺口的独立时钟、成交和逐笔汇总核算。"""
import csv
import json
import statistics
import sys
from datetime import date, datetime, time, timedelta
from decimal import Decimal
from pathlib import Path
from zoneinfo import ZoneInfo


CHICAGO = ZoneInfo("America/Chicago")


def clock(sunday):
    def stamp(offset, hour, minute):
        day = sunday + timedelta(days=offset)
        return int(datetime.combine(day, time(hour, minute), tzinfo=CHICAGO).timestamp())

    return stamp(-2, 15, 55), stamp(0, 16, 55), stamp(0, 17, 5), stamp(1, 17, 5)


def load_quotes(path, weeks):
    needed = set()
    for friday, sunday, buy, sell in weeks:
        needed.update((friday, sunday, buy, buy + 300))
        # 主路径和延迟路径各自允许等到预定卖出时刻后一小时。
        needed.update(range(sell, sell + 3901, 300))
    quotes = {}
    with path.open(encoding="utf-8-sig", newline="") as stream:
        for timestamp, op, _, _, close, _, _ in csv.reader(stream):
            t = int(timestamp)
            if t in needed:
                if t in quotes:
                    raise ValueError(f"重复五分钟棒 {t}")
                quotes[t] = Decimal(op), Decimal(close)
    return quotes


def triggered(quotes, friday, sunday):
    if friday not in quotes or sunday not in quotes:
        return False
    return quotes[sunday][1] * 100 < quotes[friday][1] * 98


def liquidate(quotes, start, end, scale=1):
    if start not in quotes:
        return 0.0
    slip = Decimal("0.0005") * scale
    fee = Decimal("0.004") * scale
    paid = quotes[start][0] * (1 + slip) * (1 + fee)
    for t in range(end, end + 3601, 300):
        if t in quotes:
            proceeds = quotes[t][0] * (1 - slip) * (1 - fee)
            return float(proceeds / paid - 1)
    return -1.0


def summarize(weeks, quotes):
    selected = [(b, s) for f, u, b, s in weeks if triggered(quotes, f, u)]
    if not selected:
        raise ValueError("没有触发周")
    regular = [liquidate(quotes, b, s) for b, s in selected]
    return {
        "e.n": len(regular),
        "e.mean": statistics.mean(regular),
        "e.median": statistics.median(regular),
        "e.win_rate": sum(r > 0 for r in regular) / len(regular),
        "e.worst": min(regular),
        "e.mean@cost2x": statistics.mean(liquidate(quotes, b, s, 2) for b, s in selected),
        "e.mean@late": statistics.mean(liquidate(quotes, b + 300, s + 300) for b, s in selected),
    }


def main(folder, target):
    weeks = []
    sunday = date(2018, 1, 7)
    while sunday <= date(2025, 12, 31):
        weeks.append(clock(sunday))
        sunday += timedelta(weeks=1)
    quotes = load_quotes(folder / "XBTUSD_5.csv", weeks)
    target.write_text(json.dumps(summarize(weeks, quotes), allow_nan=False), encoding="utf-8")


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]))
