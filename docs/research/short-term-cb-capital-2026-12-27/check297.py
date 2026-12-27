"""Validate the exports against quotes and integer cash flows without calling simulate()."""

import csv
import gzip
import json
from collections import Counter, defaultdict
from decimal import ROUND_CEILING, ROUND_FLOOR, Decimal

from capital297 import DAYS, HERE, OLD, dump, old, table


def rows(name):
    with gzip.open(HERE / (name + ".csv.gz"), "rt") as f:
        return list(csv.DictReader(f))


def group(name):
    out = defaultdict(list)
    for r in rows(name):
        out[r["account"], r["day"]].append(r)
    return out


def audit():
    raw = json.loads((HERE / "results.json").read_text())
    q = old.market()[1]
    coupons = old.pools()[1]
    inputs = {b["day"]: b for b in old.m.read(OLD / "books.json.gz")["P"]}
    actions, ranking, sales = map(group, ("fills", "ranks", "exits"))
    ledgers = group("nav")
    total = Counter()
    decomposition = []
    summary = {}
    M = 10**7
    for mode, pair in raw["diff"].items():
        bycode = Counter()
        byday = Counter()
        navgap = Counter()
        net = Counter()
        openlegs = []
        for side, sign in [("hold", -1), ("exit", 1)]:
            name = mode + "_" + side
            money = 10**13
            book = Counter()
            original = set()
            prices = {}
            income = 0
            fees = Counter()
            capacity = 0.0
            for day in DAYS:
                key = (name, day)
                (nav,) = ledgers[key]
                prev = money
                reserve = 0
                bids = ranking[key]
                for b in bids:
                    k = b["code"]
                    qty = int(b["qty"])
                    assert (
                        b["day"] == day
                        and int(b["old"]) == book[k]
                        and int(b["start"]) == prev
                    )
                    need = int(b["cap"]) * max(0, qty - book[k]) * 10015
                    assert int(b["need"]) == need
                    if b["reason"] == "held":
                        assert inputs[day]["base"][k][0] == qty
                    if b["reason"] in ("pending", "notice"):
                        continue
                    if mode != "bridge" and reserve + need > prev:
                        assert b["reason"] == "cash"
                    else:
                        assert b["reason"] != "cash"
                        reserve += need
                assert not (bids and sales[key])
                for k, n in book.items():
                    if n and k in original:
                        extra = round(coupons[k].get(day, 0) * M) * n
                        income += extra
                        bycode[k] += sign * extra
                assert income == int(nav["coupon"]), (key, income, nav)
                if bids:
                    original = {b["code"] for b in bids if b["reason"] == "held"}
                for r in actions[key]:
                    k = r["code"]
                    n = int(r["qty"])
                    px = int(r["px"])
                    o, c, v = q[k][day]
                    capacity = max(capacity, abs(n) / v)
                    raw_px = Decimal(str(o if r["tag"] == "open" else c)) * 1000
                    if mode in ("slip", "stress"):
                        if r["tag"] == "open":
                            raw_px = (raw_px * Decimal(".995")).to_integral_value(
                                rounding=ROUND_FLOOR
                            )
                        if r["tag"] == "back":
                            raw_px = (raw_px * Decimal("1.005")).to_integral_value(
                                rounding=ROUND_CEILING
                            )
                    assert px == raw_px
                    fee = 15 * abs(n) * px
                    fees[
                        "temporary" if r["tag"] in ("open", "back") else "inventory"
                    ] += fee
                    move = -n * px * 10000 - fee
                    if r["tag"] == "open":
                        prev += move
                    money += move
                    book[k] += n
                    assert (
                        money == int(r["cash"])
                        and money >= 0
                        and book[k] >= 0
                        and n % 10 == 0
                    )
                    bycode[k] += sign * move
                    total["fills"] += 1
                for s in sales[key]:
                    n = int(s["qty"])
                    op = int(s["op"])
                    c = int(s["close"])
                    cost = n * int(s["cap"]) * 10015
                    assert prev == int(s["before"]) and cost == int(s["need"])
                    if reserve + cost <= prev:
                        reserve += cost
                        assert s["reason"] != "cash"
                    else:
                        assert s["reason"] == "cash"
                    if s["reason"] == "back":
                        assert c <= int(s["cap"]) and book[s["code"]] == n
                        x = n * (op * 9985 - c * 10015)
                        net[s["code"]] += x
                        byday[day] += x
                    else:
                        openlegs.append(s["code"])
                assert prev == int(nav["before"]) and reserve == int(nav["reserved"])
                if mode != "bridge":
                    assert reserve <= prev
                value = 0
                for k, n in book.items():
                    if not n:
                        continue
                    if day in q[k]:
                        prices[k] = round(q[k][day][1] * 1000)
                    value += n * prices[k] * 10000
                    if day == DAYS[-1]:
                        bycode[k] += sign * n * prices[k] * 10000
                assert value == int(nav["value"]) and money == int(nav["cash"])
                navgap[day] += sign * (value + money + income)
                assert abs((value + money + income) / M - float(nav["equity"])) < 1e-6
                total["days"] += 1
            acct = raw["accounts"][name]
            for key, val in fees.items():
                assert abs(val / M - acct["cost"][key]) < 1e-6
            assert {k: n for k, n in book.items() if n} == {
                r["code"]: r["qty"] for r in acct["frozen"]
            }
            summary[name] = {"maxDailyShare": capacity}
        assert abs(sum(bycode.values()) / M - pair["total"]) < 1e-6
        assert sum(bycode.values()) == navgap[DAYS[-1]]
        assert (
            abs(
                (navgap[DAYS[-1]] - navgap[max(d for d in DAYS if d < "2022-08-01")])
                / M
                - pair["recent"]
            )
            < 1e-6
        )
        for k in sorted(bycode):
            if bycode[k] or net[k]:
                decomposition.append(
                    {
                        "mode": mode,
                        "code": k,
                        "total": bycode[k] / M,
                        "roundtrip": net[k] / M,
                        "other": (bycode[k] - net[k]) / M,
                        "incomplete": openlegs.count(k),
                    }
                )
        summary[mode] = {
            "roundtrip": sum(net.values()) / M,
            "other": (sum(bycode.values()) - sum(net.values())) / M,
            "recentRoundtrip": sum(x for d, x in byday.items() if d >= "2022-08-01")
            / M,
            "failed": openlegs,
        }
    table("attribution", decomposition)
    dump("audit.json", {"counts": dict(total), "detail": summary})


if __name__ == "__main__":
    audit()
