import csv
import gzip
import itertools
import json
from collections import defaultdict
from decimal import ROUND_HALF_UP
from decimal import Decimal as D

import pandas as pd
import pytest
from balance330 import (
    CLOCK,
    END,
    HERE,
    IDS,
    ROOT,
    START,
    lots,
    net,
    replay,
    schedule,
    summarize,
)


def test_lot_boundary():
    assert list(lots(pd.Series([0, 1099.99, 1100, 2099.999999999, 2100.01]))) == [
        0,
        0,
        1,
        2,
        2,
    ]


def test_calendar():
    s = schedule()
    assert (s.index[0], s.index[-1], len(s), sum(s.span)) == (
        START,
        "2023-09-27",
        214,
        326,
    )
    assert s.usable.iloc[-1] == END


def test_rounding_and_cost():
    assert net(100, 1975, 1) == 441
    assert net(1, 0, 1) == -1
    assert net(100, 5200, 11) == 15571


def test_no_reuse():
    c = pd.DataFrame(
        {"nav": [1e6, 1e6, 1e6], "exposure": [0.1, 0, 0]},
        index=["2023-09-26", "2023-09-27", END],
    )
    o = pd.DataFrame(
        {"buy": ["2023-09-26"], "sell": ["2023-09-27"], "paid": [1e5], "pnl": [0]}
    )
    assert list(replay(c, o)[0]) == [9e5, 9e5, 1e6]
    c.iloc[0, 0] += 1
    with pytest.raises(AssertionError):
        replay(c, o)


def test_signs():
    result = json.loads((HERE / "results.json").read_text())
    rows = result["rows"]
    active = [r for r in rows if r["orders"]]
    assert len(rows) == 117 and len(active) == 115
    assert all(r["early"] == 0 for r in rows if not r["orders"])
    assert result["active"] == summarize(active)
    assert sum(r["mixed"] > 0 >= r["early"] for r in active) == 14
    assert sum(r["zero"] > 0 >= r["early"] for r in active) == 61
    assert all(abs((r["mixed"] - r["early"]) - r["bias"]) < 1e-6 for r in rows)


def read(path):
    with gzip.open(path, "rt") as f:
        yield from csv.DictReader(f)


def cents(n, tick, days):
    principal = D(n) * 1000
    gross = principal * (D(tick) / 100000) * D(days) / 365
    return int(gross.quantize(D(".01"), rounding=ROUND_HALF_UP) * 100) - n


def test_independent_ledger():
    # Derive yesterday's cash from stock marks, independently of historical sale flows.
    catalog = json.loads(
        (ROOT.parents[1] / "src/features/short-term-theme/reports.json").read_text()
    )
    data = json.loads((HERE / "results.json").read_text())
    raw = {
        q["day"]: q
        for q in read(CLOCK / "panel.csv.gz")
        if q["day"] >= START
        and q["usable"] <= END
        and q["Hdaily"] == q["Sdaily"] == "True"
    }
    ledger = {
        (int(q["study"]), q["rule"], q["day"]): q for q in read(HERE / "daily.csv.gz")
    }
    assert len(raw) == data["days"] and len(ledger) == len(raw) * len(data["rows"])
    for i in IDS:
        path = ROOT / catalog[str(i)]["dir"]
        buys = defaultdict(int)
        for o in read(path / "orders.csv.gz"):
            buys[o["rule"], o["buy"]] += D(o["paid"])
        curves = defaultdict(dict)
        for c in read(path / "curves.csv.gz"):
            if c["date"] >= "2022-11-01":
                curves[c["rule"]][c["date"]] = c
        for r in [row for row in data["rows"] if row["id"] == i]:
            rule = r["rule"]
            curve = curves[rule]
            days = sorted(curve)
            start = D(curve[days[days.index(START) - 1]]["nav"])
            assert abs(D(curve[END]["nav"]) - start - D(str(r["stock"]))) < D(".000001")
            total = defaultdict(int)
            for prev, day in itertools.pairwise(days):
                if day not in raw:
                    continue
                q = ledger[i, rule, day]
                v = curve[prev]
                idle = D(v["nav"]) * (1 - D(v["exposure"])) - buys[rule, day]
                for name, b in [("cash", start), ("stock", idle)]:
                    n = int((b.quantize(D(".000001")) - 100) // 1000)
                    assert n == int(q[name + "_units"])
                    for key, field in [
                        ("early", "H13"),
                        ("late", "H15"),
                        ("low", "H13_low"),
                    ]:
                        amount = cents(n, raw[day][field], raw[day]["span"])
                        label = name + "_" + key
                        assert amount == int(q[label])
                        total[label] += amount
            for k, v in total.items():
                assert D(str(r[k])) * 100 == v
