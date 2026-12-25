"""Offline checks on frozen historical data and independent cash-flow identities."""

from collections import defaultdict
from datetime import date
from decimal import Decimal
from statistics import mean

import pytest

from allot189 import HERE, RULES, charges, flags, json, read, size

DATA = read("events")
ROWS = DATA["rows"]
FILLED = [x for x in ROWS if x["status"] == "filled"]
RESULT = json.loads((HERE / "results.json").read_text())


def test_floor_and_minimum():
    assert size(900, 10, False) == (100, 1000)
    assert size(900, 10, True) == (0, 0)
    assert size(900, 9.9999, False) == (0, 0)
    assert size(1000, 100, False) == (0, 0)
    assert size(1, 0.1, False) == (90000, 9000)


def test_boundaries():
    assert all(flags(0.15, 0.05, 5e9).values())
    assert not flags(0.149, 0.04, 6e9)["HC"]
    assert not flags(0.16, 0.051, 6e9)["HC"]
    assert charges(1000, "2021-01-01", False) == pytest.approx(5.01)
    assert charges(100000, "2021-01-01", True) == pytest.approx(126)


def test_announcement_and_price_sample():
    docs = json.loads((HERE / "documents.json").read_text())
    assert set(docs) == {x["bond"] for x in ROWS if x["sample"]}
    assert len(docs) == 94 and all(d["verified"] for d in docs.values())
    quotes = json.loads((HERE / "crosscheck.json").read_text())
    assert len(quotes) == 194 and sum(d["match"] for d in quotes.values()) == 191
    assert max(abs(r["base"] - r["other"]) for r in quotes.values()) < 0.031


def test_complete_calendar():
    cal = DATA["days"]
    assert len(ROWS) == 765 and len(FILLED) == 760
    assert len({x["stock"] for x in ROWS}) == 707
    assert cal[-1] == "2023-09-28"
    for r in FILLED:
        assert cal[cal.index(r["date"]) + 1] == r["sell"] == r["subscribe"]
        assert cal[cal.index(r["list_day"]) + 1] == r["later_day"]
        assert not r["stuck"]


def test_lot_and_reserve():
    for r in FILLED:

        def allocation(qty, r=r):
            return int(Decimal(str(r["amount"])) * qty // 1000) * 1000

        def total(qty, r=r, allocation=allocation):
            return qty * r["limit"] * 1.01 + allocation(qty)

        q = r["qty"]
        assert allocation(q) == r["face"] > 0
        assert r["open"] <= r["limit"]
        assert total(q) <= 100000 + 1e-6 and total(q + 100) > 100000
        assert r["paid"] + r["face"] <= 100000


def test_pnl_and_benchmark():
    for r in FILLED:
        days = (date.fromisoformat(r["sell"]) - date.fromisoformat(r["date"])).days
        locked = (date.fromisoformat(r["list_day"]) - date.fromisoformat(r["date"])).days
        debt = r["face"] * r["list_price"] / 100
        gross = r["stock_out"] - r["stock_in"] + debt - r["face"]
        carry = 0.02 * (r["paid"] * days + r["face"] * locked) / 365
        assert gross - r["cost"] - carry == pytest.approx(r["cash"] * 100000, abs=1e-6)
        assert r["market"] * 100000 == pytest.approx(
            gross - r["cost"] - r["paid"] * r["benchmark"] - 0.02 * r["face"] * locked / 365
        )
        assert r["stress"] < r["cash"] and r["cut"] < r["cash"]


@pytest.mark.parametrize("rule", RULES)
def test_wallet(rule):
    orders = defaultdict(list)
    for r in ROWS:
        if rule in r["rules"]:
            orders[r["date"]].append(r)
    assert mean(mean(x["cash"] for x in g) for g in orders.values()) == pytest.approx(
        RESULT[rule]["net"]
    )
    # Cash stays in the wallet until subscription. Earmark face on D and pay on S.
    wallet = 1e6
    due = defaultdict(float)
    incoming = defaultdict(float)
    debt = 0.0
    redeemed = defaultdict(float)
    bought = []
    for d, cash, stocks, bonds, nav in read("accounts")[rule]:
        wallet -= due[d]
        assert wallet >= 0
        holdings = reserved = 0.0
        for r in sorted(orders[d], key=lambda x: (-x["adv"], x["bond"]))[: int(wallet // 100000)]:
            if r["status"] != "filled":
                continue
            bought.append(r["bond"])
            wallet -= r["paid"]
            holdings += r["stock_marks"][0]
            reserved += r["face"]
            due[r["subscribe"]] += r["face"]
            incoming[r["sell"]] += r["received"]
            incoming[r["list_day"]] += r["face"] * r["list_price"] * 0.00998
            redeemed[r["list_day"]] += r["face"]
        assert wallet >= reserved
        wallet += incoming[d]
        debt += reserved - redeemed[d]
        assert [cash, stocks, bonds, nav] == pytest.approx(
            [wallet - reserved, holdings, debt, wallet - reserved + debt + holdings], abs=0.00001
        )
    assert bought == RESULT[rule]["account"]["orders"]
    assert debt == 0 and wallet == pytest.approx(RESULT[rule]["account"]["nav"])
    assert RESULT[rule]["holm"] == 1 and not RESULT[rule]["watch"]


def test_direction_counts():
    m = read("matched")
    assert len(m) == 757
    for k, n, neg in [("P0", 31, 29), ("P2", 77, 70)]:
        cases = [v["gap"][0] for v in m.values() if v[k][0]]
        assert len(cases) == n and sum(g < 0 for g in cases) == neg
