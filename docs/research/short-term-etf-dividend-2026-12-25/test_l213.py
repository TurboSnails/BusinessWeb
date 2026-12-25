import math
from collections import Counter
from statistics import mean

import pandas as pd
import pytest

from events213 import (
    ACTIONS,
    CASH,
    FEE,
    MODES,
    RULES,
    D,
    F,
    I,
    Q,
    liquid,
    read,
    simulate,
)
from stats213 import infer

EVENTS = read("events.json.gz")
REPORT = read("results.json")
BOOK = read("accounts.json.gz")


def test_notices():
    assert len(Q) == len(F) == 104
    assert Counter(x["reason"] for x in ACTIONS) == {"": 597, "split": 1, "dates": 1}
    assert sum(x["raw_pay"] != x["pay"] for x in ACTIONS) == 7
    assert sum(x["raw_record"] != x["record"] for x in ACTIONS) == 5
    assert CASH["510310"]["2025-08-01"] == (0.041, "2025-08-06")
    assert CASH["159336"] == {"2025-10-23": (0.03, "2025-10-24")}
    for x in ACTIONS:
        if x["reason"]:
            continue
        assert F[x["code"]]["documents"][x["key"]]["dates"] == [
            x["record"],
            x["ex"],
            x["pay"],
        ]
        assert x["notice"] < x["record"] < x["ex"] <= x["pay"]


def test_income():
    i = I["2025-08-01"]
    assert simulate("510310", i - 1, i)["cash"] > 0
    assert simulate("510310", i, i + 1)["cash"] == 0


def test_late_sale_and_limit(monkeypatch):
    i = I["2025-08-01"]
    rows = {D[h]: [1, 1, 1, 1, 10, 5000] for h in range(i - 1, i + 4)}
    monkeypatch.setitem(Q, "510310", {"bars": rows})
    rows[D[i + 1]] = [0.89] * 6
    t = simulate("510310", i, i + 1)
    assert t["end"] == D[i + 2] and not t["cash"]
    rows[D[i]] = [1.02] * 6
    assert not simulate("510310", i, i + 1)["qty"]


def test_missing_liquidity_and_split():
    assert liquid("159922", I["2024-11-29"], I["2024-12-02"]) == 0
    assert liquid("510300", 19, 22) == 0


def test_alignment():
    for rule, obj in EVENTS.items():
        assert len(obj["events"]) + sum(obj["excluded"].values()) == 599
        for e in obj["events"]:
            k = e["code"]
            x = next(a for a in ACTIONS if a["code"] == k and a["ex"] == e["ex"])
            assert x["notice"] < e["entry"]
            anchor = I[x["pay"] if rule == "pay" else x["ex"]]
            assert [I[e[d]] - anchor for d in ("entry", "exit")] == list(RULES[rule])
            if e["peer"]:
                assert k != e["peer"] and F[k]["index"] == F[e["peer"]]["index"]
                assert liquid(e["peer"], I[e["entry"]], I[e["exit"]]) >= 1000


@pytest.mark.parametrize("rule", RULES)
def test_rebuild(rule):
    obj = EVENTS[rule]
    r = REPORT[rule]
    for mode in MODES:
        book = BOOK[rule][mode]
        taken = {(d, k) for d, k in book["trades"]}
        assert len(taken) == len(book["trades"])
        gain = 0
        due = Counter()
        profit = {}
        for e in obj["events"]:
            t = e["trades"][mode]
            q = t["qty"]
            k = e["code"]
            a = e["entry"]
            d = t["end"]
            profit.setdefault(a, []).append(t["net"])
            if not q:
                continue
            assert q % 100 == 0 and not t["unresolved"] and t["cost"] <= 100000
            income = sum(c for x, (c, _) in CASH[k].items() if a < x <= d)
            pnl = q * (
                t["sell"]
                - t["buy"]
                + income
                - FEE * (1 + (mode == "double")) * (t["buy"] + t["sell"])
            )
            assert math.isclose(pnl, t["net"] * t["cost"], abs_tol=1e-7)
            assert t["gross"] == pytest.approx(t["raw"] + t["cash"])
            if (a, k) in taken:
                gain += pnl
                for x, (c, p) in CASH[k].items():
                    if a < x <= d:
                        for h in range(I[x], I[p]):
                            due[D[h]] += q * c
        assert gain == pytest.approx(r["accounts"][mode]["final"] - 1000000, abs=1e-6)
        assert mean(map(mean, profit.values())) == pytest.approx(
            r[{"base": "net", "open": "opening"}.get(mode, mode)]
        )
        for d, c, m, v, y, dd in book["daily"]:
            assert abs(due[d] - v) < 1e-6 and abs(c + m + v - y) < 1e-6 and dd <= 0


def test_cross_audit():
    x = read("audit.json")
    assert x["aligned"] == 29 and x["small"] == 26 and not x["bad"]
    for b in [x["minute"], x["bridge"]["all"]]:
        assert b.get("later", b["opening"]) == pytest.approx(
            b.get("close", b["opening"]) + b["buy"] + b["sell"]
        )
    assert x["diff"]["mean"] == pytest.approx(REPORT["cross"]["B"]["opening"])


def test_null():
    assert infer(pd.Series(dtype=float))["p"] == 1
    assert all(not r["watch"] and r["holm"] == 1 for r in REPORT.values())
