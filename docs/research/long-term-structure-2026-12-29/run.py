"""美国油价突破策略。输入为锁定快照所在目录，第二个参数为本地输出目录。"""
import calendar
import csv
from datetime import date
from decimal import Decimal
import json
import math
from pathlib import Path
import sys


def month_label(t):
    return f"{1946 + t // 12}-{1 + t % 12:02d}"


MONTHS = tuple(month_label(t) for t in range(960))
START = 60
RATE = 0.001


def read_inputs(inputs):
    oil = []
    with (inputs / "oil.csv").open(encoding="utf-8-sig") as f:
        for month, row in zip(MONTHS, csv.DictReader(f), strict=True):
            price = Decimal(row["WTISPLC"]) * 1000
            if (row["observation_date"] != month + "-01" or not price.is_finite()
                    or price <= 0 or int(price) != price):
                raise ValueError(f"WTI 观测异常 {month}")
            oil.append(int(price))
    market = {}
    for month, excess, cash in json.loads((inputs / "ff-factors.json").read_text())["rows"]:
        if month in market:
            raise ValueError(f"重复股票月份 {month}")
        r, f = (excess + cash) / 100, cash / 100
        if not all(math.isfinite(x) and x > -1 for x in (r, f)):
            raise ValueError(f"无效收益 {month}")
        market[month] = r, f
    return oil, [market[m] for m in MONTHS[START:]]


def breakouts(oil):
    """季度严格新高。三个月之和与均价的排序一致。"""
    sums = [sum(oil[i:i + 3]) for i in range(0, len(oil) - 2, 3)]
    return [i >= 12 and x > max(sums[i - 12:i]) for i, x in enumerate(sums)]


def weight(flags, t, lag=0):
    # 截至 t−2−lag 的月份共有 t−1−lag 个。end 是完整季度数。
    end = (t - 1 - lag) // 3
    if not 16 <= end <= len(flags):
        raise ValueError("突破信号缺少历史数据")
    return 0.5 if any(flags[end - 4:end]) else 1.0


def simulate(market, targets, rate):
    nav, turns = [1.0], []
    before = 0.0
    for (stock, cash), w in zip(market, targets, strict=True):
        traded = abs(w - before)
        gross = w * (1 + stock) + (1 - w) * (1 + cash)
        nav.append(nav[-1] * (1 - rate * traded) * gross)
        turns.append(traded)
        before = w * (1 + stock) / gross
    return nav, turns


def month_end(month):
    year, m = map(int, month.split("-"))
    return date(year, m, calendar.monthrange(year, m)[1]).isoformat()


def main(inputs: Path, out: Path):
    oil, market = read_inputs(inputs)
    flags = breakouts(oil)
    out.mkdir(parents=True, exist_ok=True)
    for name, lag, rate in [("nav", 0, RATE), ("nav-cost2x", 0, 2 * RATE), ("nav-late", 1, RATE)]:
        targets = [weight(flags, t, lag) for t in range(START, len(MONTHS))]
        nav, _ = simulate(market, targets, rate)
        bench, _ = simulate(market, [1.0] * len(targets), rate)
        cash = [0.0] + [f for _, f in market]
        with (out / f"{name}.csv").open("w", newline="") as f:
            writer = csv.writer(f)
            writer.writerow(["date", "nav", "bench_nav", "cash"])
            for row in zip(map(month_end, MONTHS[START - 1:]), nav, bench, cash, strict=True):
                writer.writerow(row)


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]))
