"""油价创新高后的减仓规则。按可用月份展开信号，再独立维护股、债两本账。"""
import calendar
import csv
import json
import sys
from datetime import date
from decimal import Decimal
from pathlib import Path


def serial(year, month):
    if not 1 <= month <= 12:
        raise ValueError("月份无效")
    return 12 * year + month - 1


def month_end(i):
    year, m = divmod(i, 12)
    return date(year, m + 1, calendar.monthrange(year, m + 1)[1])


START = serial(1951, 1)
END = serial(2025, 12)


def prices(path):
    oil = {}
    with path.open(encoding="utf-8-sig", newline="") as handle:
        for row in csv.DictReader(handle):
            day = date.fromisoformat(row["observation_date"])
            i = serial(day.year, day.month)
            value = Decimal(row["WTISPLC"]) * 1000
            if i in oil or value <= 0 or value != int(value):
                raise ValueError(f"检查油价数据 {day}")
            oil[i] = int(value)
    if sorted(oil) != list(range(serial(1946, 1), END + 1)):
        raise ValueError("油价序列未覆盖指定的 960 个月或存在额外月份")
    return oil


def factors(path):
    rows = json.loads(path.read_text(encoding="utf-8"), parse_float=Decimal)["rows"]
    market = {}
    for label, excess, risk_free in rows:
        i = serial(*map(int, label.split("-")))
        if i in market:
            raise ValueError(f"重复收益月 {label}")
        market[i] = (1 + (Decimal(excess) + risk_free) / 100, 1 + Decimal(risk_free) / 100)
    if not all(m in market for m in range(START, END + 1)):
        raise ValueError("缺少持仓月收益")
    return market


def reduced_months(oil, delay):
    history = []
    reduced = set()
    for end in range(min(oil) + 2, max(oil) + 1, 3):
        current = oil[end - 2] + oil[end - 1] + oil[end]
        if len(history) >= 12 and current > max(history[-12:]):
            first = end + delay
            reduced.update(range(first, first + 12))
        history.append(current)
    return reduced


def account(monthly, reduced, fee):
    stock, bills = Decimal(0), Decimal(1)
    wealth = [stock + bills]
    for m in range(START, END + 1):
        goal = wealth[-1] / 2 if m in reduced else wealth[-1]
        cost = fee * abs(goal - stock)
        available = wealth[-1] - cost
        r_stock, r_bills = monthly[m]
        after_trade = available / 2 if m in reduced else available
        stock = after_trade * r_stock
        bills = (available - after_trade) * r_bills
        wealth.append(stock + bills)
    return wealth


def measure(path):
    high = path[0]
    drawdown = Decimal(0)
    for value in path:
        high = max(high, value)
        drawdown = min(drawdown, value / high - 1)
    growth = (path[-1] / path[0]) ** (Decimal(12) / (len(path) - 1)) - 1
    return float(growth), float(drawdown)


def sections(strategy, baseline):
    # 每个区间都保留第一笔月收益所需的上月末资产，不重新收费。
    cut = serial(2015, 1) - START
    middle = (len(strategy) - 1) // 2
    yield "@half1", strategy[:middle + 1], baseline[:middle + 1]
    yield "@half2", strategy[middle:], baseline[middle:]
    yield "@from2015", strategy[cut:], baseline[cut:]

    def annual_advantage(i):
        return strategy[i + 12] / strategy[i] - baseline[i + 12] / baseline[i]

    # 选定同一自然年，去掉该年的增长倍数，保留后续月份的原收益。
    best = max(range(0, len(strategy) - 1, 12), key=annual_advantage)

    def remove_year(path):
        scale = path[best] / path[best + 12]
        return path[:best + 1] + [value * scale for value in path[best + 13:]]

    yield "@drop_best_year", remove_year(strategy), remove_year(baseline)


def main(folder, target):
    oil = prices(folder / "oil.csv")
    monthly = factors(folder / "ff-factors.json")
    metrics = {}

    def compare(label, strategy, baseline):
        for prefix, path in [("s", strategy), ("b", baseline)]:
            metrics[prefix + ".cagr" + label], metrics[prefix + ".maxdd" + label] = measure(path)

    for suffix, delay, fee in [("", 2, "0.001"), ("@cost2x", 2, "0.002"), ("@late", 3, "0.001")]:
        strategy = account(monthly, reduced_months(oil, delay), Decimal(fee))
        baseline = account(monthly, set(), Decimal(fee))
        compare(suffix, strategy, baseline)
        if not suffix:
            for section in sections(strategy, baseline):
                compare(*section)
            with target.with_name("nav.csv").open("w", encoding="utf-8", newline="") as handle:
                writer = csv.writer(handle)
                writer.writerow(["date", "nav"])
                writer.writerows((month_end(m), value) for m, value in enumerate(strategy, START - 1))
    target.write_text(json.dumps(metrics, allow_nan=False), encoding="utf-8")


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]))
