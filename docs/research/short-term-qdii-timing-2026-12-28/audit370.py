"""Independent checks from L-369. No imports from the scheduling or pricing engine."""

import csv
import gzip
import json
import math
from decimal import Decimal as D
from pathlib import Path

HERE = Path(__file__).resolve().parent
SRC = HERE.parent / "short-term-qdii-inventory-2026-12-28"


def compare(rows, marks, prices):
    # Weight for the next return computed from the uninvested fraction.
    weights = [1 - D(r["cash"]) / D(r["wealth"]) for r in rows[:-1]]
    dates = [r["day"][:4] for r in rows[1:]]
    overall = sum(weights) / len(weights)
    annual = {
        y: sum(w for w, a in zip(weights, dates, strict=True) if a == y)
        / dates.count(y)
        for y in set(dates)
    }
    values = [D(100000), D(100000)]
    for i, r in enumerate(marks):
        assert r["day"] == rows[i]["day"]
        assert D(r["active"]) == D(rows[i]["wealth"]) and D(r["hold"]) == D(
            rows[i]["hold"]
        )
        if i:
            for k, w in enumerate([overall, annual[dates[i - 1]]]):
                shares = values[k] * w / prices[i - 1]
                values[k] += shares * (prices[i] - prices[i - 1])
        assert max(
            abs(values[0] - D(r["constant"])), abs(values[1] - D(r["annual"]))
        ) < D(".000001")


def reprice(prices, order, units, cash):
    # Balances in 1/10000 CNY. Lots of 100 at prices in thousandths.
    for s, b in order:
        cash += units * prices[s] * 999
        units, cash = divmod(cash, prices[b] * 1001)
    return cash + units * prices[-1] * 1000


def check_dd(prices, order, units, cash):
    sell, buy = map(set, zip(*order, strict=True))
    worst = 0
    top = D(100000)
    cash = D(cash) / 10000
    for day, v in enumerate(prices):
        lot = D(v) / 10
        if day in sell:
            cash += units * lot * D(".999")
            units = 0
        elif day in buy:
            units, cash = divmod(cash, lot * D("1.001"))
        wealth = units * lot + cash
        top = max(top, wealth)
        worst = min(worst, wealth / top - 1)
    return float(worst * 100)


def attribution(trades, days, rows):
    # Isolate round-trip log changes versus unchanged inventory, keeping idle drift.
    runs = []
    last = None
    for tr in trades:
        day = days.index(tr["sell"])
        if last is None or day > last + 1:
            runs.append({"start": tr["sell"], "size": 0, "log": 0.0})
        last = days.index(tr["buy"])
        runs[-1]["end"] = tr["buy"]
        runs[-1]["size"] += 1
        runs[-1]["log"] += tr["logGain"]
    ratio = float(rows[-1]["wealth"]) / float(rows[-1]["hold"])
    for t in runs:
        t["excluding"] = 100 * (ratio * math.exp(-t["log"]) - 1)
    return runs


def run():
    trades = json.loads((SRC / "trades.json").read_text())
    base = json.loads((HERE / "results.json").read_text())
    grouped = json.loads((HERE / "grouped.json").read_text())
    with (SRC / "daily.csv").open() as f:
        raw = list(csv.DictReader(f))
    with (HERE / "daily.csv").open() as f:
        daily = list(csv.DictReader(f))
    audit = {}
    for code, details in trades.items():
        orig = details["main"]
        rows = [r for r in raw if r["code"] == code]
        days = [r["day"] for r in rows]
        prices = []
        for r in rows:
            prices.append(int(r["close"]) or prices[-1])
        compare(rows, [r for r in daily if r["code"] == code], prices)
        runs = attribution(orig, days, rows)
        assert [r["size"] for r in runs] == grouped[code]["lengths"]
        order = [(days.index(t["sell"]), days.index(t["buy"])) for t in orig]
        eligible = []
        for a, b in order:
            legal = {a}
            if days[a][:4] == days[b][:4]:
                legal = {
                    i
                    for i in range(1, len(rows) - (b - a))
                    if rows[i]["sell"] == "1"
                    and rows[i + b - a]["buy"] == "1"
                    and days[i][:4] == days[i + b - a][:4] == days[a][:4]
                }
            eligible.append(legal)
        lots = int(rows[0]["units"]) // 100
        cash = int(D(rows[0]["cash"]) * 10000)
        checks = {}
        for label, stats in [
            ("draws", base[code]["random"]),
            ("grouped", grouped[code]),
        ]:
            count = dd_count = win = safer = joint = 0
            with gzip.open(HERE / f"{label}.csv.gz", "rt") as f:
                for entry in csv.DictReader(f):
                    if entry["code"] != code:
                        continue
                    count += 1
                    sales = list(map(int, entry["saleIndices"].split()))
                    pairs = []
                    for j, (a, b) in enumerate(order):
                        i = sales[j]
                        assert i in eligible[j]
                        if j:
                            assert i > pairs[-1][1]
                            if label == "grouped":
                                assert (i == pairs[-1][1] + 1) == (
                                    a == order[j - 1][1] + 1
                                )
                        pairs.append((i, i + b - a))
                    end = reprice(prices, pairs, lots, cash)
                    assert end == D(entry["end"]) * 10000
                    if count % 100 == 1 or count == 9999:
                        assert (
                            abs(
                                check_dd(prices, pairs, lots, cash) - float(entry["dd"])
                            )
                            < 1e-9
                        )
                        dd_count += 1
                    rich = end >= D(rows[-1]["wealth"]) * 10000
                    safe = (
                        float(entry["dd"])
                        >= base[code]["accounts"]["active"]["dd"] - 1e-10
                    )
                    win += rich
                    safer += safe
                    joint += rich and safe
            assert count == 9999 and (win, safer, joint) == (
                stats["win"],
                stats["safer"],
                stats["both"],
            )
            checks[label] = {"end": count, "dd": dd_count}
        audit[code] = {"daily": len(rows), "checked": checks, "runs": runs}
        print(code, max(runs, key=lambda t: t["log"]), flush=True)
    (HERE / "audit.json").write_text(
        json.dumps(audit, indent=2, allow_nan=False) + "\n"
    )


if __name__ == "__main__":
    run()
