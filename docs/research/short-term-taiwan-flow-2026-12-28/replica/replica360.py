"""Independent, standard-library L-360 replay. Usage: replica360.py panel.csv.gz out.csv."""

import argparse
import csv
import gzip
import itertools
import math
import re
from dataclasses import dataclass
from decimal import Decimal
from statistics import median

FIELDS = [
    "date",
    "rule",
    "code",
    "control",
    "gross",
    "net",
    "stress",
    "late",
    "cgross",
    "cnet",
    "cstress",
    "clate",
]
RULES = "ABCD"


@dataclass(frozen=True, slots=True)
class Bar:
    opening: Decimal
    close: Decimal
    amount: int
    trust: int | None
    foreign: int | None
    pre: Decimal
    ref: Decimal
    base: Decimal
    valid: bool
    complete: bool


def parse(row):
    def price(key):
        return Decimal(row[key] or "0")

    o, h, low, c = map(price, ("o", "h", "l", "c"))
    amount = int(row["amt"] or 0)
    valid = (
        0 < low <= o <= h and low <= c <= h and amount > 0 and int(row["vol"] or 0) > 0
    )
    complete = all(row[k] and Decimal(row[k]).is_finite() for k in "FTDA")
    return Bar(
        o,
        c,
        amount,
        int(row["T"]) if complete else None,
        int(row["F"]) if complete else None,
        price("pre"),
        price("ref"),
        price("base"),
        valid,
        complete and bool(row["pre"]),
    )


def read_panel(stream):
    # Align each stock to the market calendar. A missing stock-day takes a slot.
    days, records = set(), {}
    for row in csv.DictReader(stream):
        day, code = row["date"], row["code"]
        days.add(day)
        if not re.fullmatch("[1-9][0-9]{3}", code):
            continue
        history = records.setdefault(code, {})
        if day in history:
            raise ValueError(f"Duplicate stock-day {code} {day}")
        history[day] = parse(row)
    calendar = sorted(days)
    return calendar, {
        code: [bars.get(day) for day in calendar] for code, bars in records.items()
    }


@dataclass(frozen=True, slots=True)
class Stock:
    code: str
    direction: int
    ten: Decimal
    one: Decimal
    liquidity: float


def eligible(code, window):
    if any(bar is None or not bar.valid for bar in window):
        return None
    last = window[-1]
    if last.close < 10:
        return None
    for prev, bar in itertools.pairwise(window):
        if (
            not bar.complete
            or bar.pre
            or 1000 * abs(bar.close - prev.close) > 101 * prev.close
        ):
            return None
    liquidity = median(bar.amount for bar in window[1:])
    if liquidity < 50_000_000:
        return None

    def change(old):
        return 100 * (last.close - old.close) / old.close

    direction = int(last.close > last.opening) - int(last.close < last.opening)
    return Stock(code, direction, change(window[0]), change(window[-2]), liquidity)


def scores(five):
    today = five[-1]
    if today.trust <= 0:
        return {}
    result = {"A": today.trust * today.close}
    if max(b.trust for b in five[:-1]) <= 0:
        result["B"] = result["A"]
    if min(b.trust for b in five) > 0:
        result["C"] = sum(b.trust * b.close for b in five)
        if sum(b.foreign for b in five) < 0:
            result["D"] = result["C"]
    return result


def closest(target, candidates):
    def distances():
        for other in candidates:
            if target.direction != other.direction:
                continue
            x = abs(target.ten - other.ten) / 4
            y = abs(target.one - other.one) / 2
            ratio = target.liquidity / other.liquidity
            if max(x, y) > 1 or not 1 / 3 <= ratio <= 3:
                continue
            z = math.log(ratio, 3)
            yield float(x * x + y * y) + z * z, other.code

    return min(distances(), default=(math.inf, ""))[1]


# These are ratios of sale proceeds to purchase cost at unchanged prices.
def retention(slip):
    commission = Decimal("0.001425")
    tax = Decimal("0.003")
    return (1 - slip) * (1 - commission - tax) / ((1 + slip) * (1 + commission))


NORMAL = retention(Decimal("0.001"))
DOUBLE = retention(Decimal("0.002"))


def execute(history, entry):
    def basis(day):
        bar = history[day]
        previous = history[day - 1]
        if bar and bar.base > 0:
            return bar.base
        return previous.close if previous else 0

    buy = history[entry]
    if not buy or buy.opening <= 0 or 100 * buy.opening >= 109 * basis(entry):
        return (0.0,) * 3

    # The buyer at the ex-date open has no entitlement for that day.
    units = Decimal(1)
    for day in range(entry + 1, entry + 8):
        sale = history[day]
        if sale is None:
            continue
        if sale.ref > 0:
            units *= sale.pre / sale.ref
        if day < entry + 5:
            continue
        reference = basis(day)
        if reference > 0 and 100 * sale.opening > 91 * reference:
            proceeds = units * sale.opening / buy.opening
            return tuple(
                float(100 * (proceeds * scale - 1)) for scale in (1, NORMAL, DOUBLE)
            )
    return (-100.0,) * 3


def returns(history, signal):
    return (*execute(history, signal + 1), execute(history, signal + 2)[1])


def replay(calendar, histories):
    for t in range(10, len(calendar) - 9):
        universe = {}
        ranks = {rule: [] for rule in RULES}
        for code, bars in histories.items():
            stock = eligible(code, bars[t - 10 : t + 1])
            if stock is None:
                continue
            universe[code] = stock
            for rule, value in scores(bars[t - 4 : t + 1]).items():
                ranks[rule].append((-value, code))
        for rule, ranking in ranks.items():
            selected = [code for _, code in sorted(ranking)[:5]]
            pool = [s for s in universe.values() if s.code not in selected]
            for code in selected:
                control = closest(universe[code], pool)
                matched = returns(histories[control], t) if control else ("",) * 4
                yield (
                    calendar[t],
                    rule,
                    code,
                    control,
                    *returns(histories[code], t),
                    *matched,
                )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("panel")
    parser.add_argument("output")
    args = parser.parse_args()
    with gzip.open(args.panel, "rt", encoding="utf-8-sig", newline="") as stream:
        calendar, histories = read_panel(stream)
    with open(args.output, "w", encoding="utf-8", newline="") as stream:
        writer = csv.writer(stream)
        writer.writerow(FIELDS)
        writer.writerows(replay(calendar, histories))


if __name__ == "__main__":
    main()
