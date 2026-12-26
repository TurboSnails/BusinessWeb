"""Validate every cash flow and position from the raw bars without calling execution code."""

from bisect import bisect_right
from collections import Counter, defaultdict
from decimal import ROUND_HALF_UP, Decimal

from input255 import DS, HERE, IX, m

# isort: split
from sources251 import market


def raw(scale):
    return m.read(HERE / f"bars{scale}.json.gz")


def ticks(x):
    return int((Decimal(str(x)) * 1000).to_integral_exact())


def zoom(fine, coarse, scale):
    count = Counter()
    for k, v in fine.items():
        for d, values in v["days"].items():
            if d not in coarse[k]["days"]:
                continue
            fast = sorted(b for b in values if "10:30" < b[0] <= "11:30")
            slow = [b for b in coarse[k]["days"][d] if b[0] == "11:30"]
            count["dates"] += 1
            if len(fast) != 60 // scale or len(slow) != 1:
                continue
            slow = slow[0]
            count["both"] += 1
            count["diff_open"] += fast[0][1] != slow[1]
            count["diff_close"] += fast[-1][4] != slow[4]
            count["diff_volume"] += sum(b[5] for b in fast) != slow[5]
    return dict(count)


def check_order(o, bars, q, dates, div):
    code = o["code"]
    gross = 0
    for buy, parts in ((True, o["buys"]), (False, o["sales"])):
        for p in parts:
            d = p["date"]
            (row,) = [r for r in bars[code]["days"][d] if r[0] == p["time"]]
            assert p["qty"] > 0 and p["qty"] % 10 == 0
            assert p["volume"] == row[5] * (10 if code.startswith("11") else 1)
            assert p["qty"] * div <= p["volume"]
            sign = 1 if buy else -1
            total = sum(ticks(x) for x in row[1:5])
            assert p["price"] == -sign * ((-sign * total) // 4)
            assert d in q[code]
            prev = dates[code][bisect_right(dates[code], DS[IX[d] - 1]) - 1]
            bound = int(
                (
                    Decimal(str(q[code][prev][1])) * (1200 if buy else 800)
                ).to_integral_value(rounding=ROUND_HALF_UP)
            )
            if buy:
                assert p["bad"] == min(ticks(o["cap"]), ticks(row[2]))
                assert d == o["entry"] and "10:30" < p["time"] <= "11:30"
                assert max(p["price"], ticks(row[1])) < bound
                assert max(p["price"], ticks(row[1])) <= ticks(o["cap"])
            else:
                assert p["bad"] == ticks(row[3])
                assert min(p["price"], ticks(row[1])) > bound
                assert 0 <= IX[d] - IX[o["target"]] <= 10
                assert d > o["target"] or p["time"] > "10:30"
            gross -= sign * p["price"] * p["qty"] * (1000 + sign * 3)
    assert gross == o["pnl"]
    assert o["qty"] == sum(p["qty"] for p in o["buys"])
    assert o["qty"] == sum(p["qty"] for p in o["sales"]) + o["remaining"]
    assert o["adverse"] <= o["pnl"]


def validate(b, bars, q, dates, div):
    flows = Counter()
    marks = Counter()
    busy = set()
    for o in b["orders"]:
        d = o["entry"]
        k = o["code"]
        if (k, d) in busy:
            assert o["status"] == "occupied"
            continue
        if o["status"] == "cash":
            continue
        assert o["status"] in ("fill", "miss")
        busy.add((k, d))
        if o["status"] == "miss":
            continue
        check_order(o, bars, q, dates, div)
        assert o["qty"] <= o["wanted"] == 100000000000 // (10030 * ticks(o["cap"])) * 10
        assert o["cost"] == sum(p["price"] * p["qty"] * 1003 for p in o["buys"])
        flows[d] -= o["cost"]
        sold = Counter()
        for p in o["sales"]:
            flows[p["date"]] += p["qty"] * p["price"] * 997
            sold[p["date"]] += p["qty"]
        holding = o["qty"]
        for day in DS[IX[d] : IX[o["end"]] + 1]:
            busy.add((k, day))
            holding -= sold[day]
            if day in q[k]:
                close = q[k][day][1]
            if day < o["end"]:
                marks[day] += ticks(close) * holding * 1000
    cash = 10**12
    assigned = defaultdict(list)
    for o in b["orders"]:
        if o["status"] != "occupied":
            assigned[o["entry"]].append(o["status"])
    for d, actual, marked, nav in b["nav"]:
        n = cash // 10**11
        assert "cash" not in assigned[d][:n]
        assert all(z == "cash" for z in assigned[d][n:])
        cash += flows[d]
        assert (
            cash == actual
            and cash >= 0
            and marks[d] == marked
            and cash + marks[d] == nav
        )


def pnl_bridge(old, new):
    def indexed(b):
        return {r["uid"]: r for r in b["orders"] if r["status"] == "fill"}

    a, b = indexed(old), indexed(new)
    common = set(a) & set(b)
    only_a = sum(a[i]["pnl"] for i in set(a) - common)
    only_b = sum(b[i]["pnl"] for i in set(b) - common)
    quantity = sum(
        a[i]["pnl"] * (b[i]["qty"] / a[i]["qty"] - 1) for i in sorted(common)
    )
    diff = sum(b[i]["pnl"] - a[i]["pnl"] for i in common)
    return {
        "common": len(common),
        "removed": len(a) - len(common),
        "added": len(b) - len(common),
        "lost": -only_a / 1e6,
        "gained": only_b / 1e6,
        "quantity": quantity / 1e6,
        "exit": (diff - quantity) / 1e6,
    }


def main():
    _, q, *_ = market()
    dates = {k: sorted(v) for k, v in q.items()}
    bars = {s: raw(s) for s in [5, 15, 60]}
    accounts = m.read(HERE / "books.json.gz")
    checks = Counter()
    for case, books in accounts.items():
        _start, s, div = case.split("_")
        for b in books.values():
            validate(b, bars[int(s)], q, dates, int(div))
            checks["accounts"] += 1
            checks["days"] += len(b["nav"])
            checks["orders"] += len(b["orders"])
    bridge = {
        div: pnl_bridge(
            accounts["2023-09-18_60_0"]["NMR"], accounts[f"2023-09-18_60_{div}"]["NMR"]
        )
        for div in (100, 1000)
    }
    result = {
        "verified": dict(checks),
        "cross": {s: zoom(bars[s], bars[60], s) for s in (5, 15)},
        "bridge": bridge,
    }
    m.write(HERE / "audit.json", result)
    print(result)


if __name__ == "__main__":
    main()
