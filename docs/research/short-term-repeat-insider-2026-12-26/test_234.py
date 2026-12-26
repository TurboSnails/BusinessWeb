import json
from types import SimpleNamespace

import numpy as np
import pandas as pd
import pytest

from run234 import HERE, REFS, RULES, choose, subsequent, window
from source234 import exchange, key, link


def row(i, filing, shares=100, cents=1000, factor=1):
    return SimpleNamespace(
        i=i, date=filing, trade=i, shares=shares, cents=cents, factor=factor
    )


def test_precision():
    assert key("000001", " Ｂ ", 1, -150, 5.055) == ("000001", "B", 1, -200, 506)
    assert key("600001", "A", 1, -150, 5)[-2] == -150
    assert key("600001", "A", 1, 100, 0) is None


def test_filing():
    r = {
        "CHANGE_DATE": "2019-09-02",
        "COMPANY_CODE": "600001",
        "DUTY": "董事",
        "STOCK_TYPE": "A股",
        "CHANGE_REASON": "二级市场买卖",
        "NAME": "A",
        "CHANGE_NUM": 100,
        "CURRENT_AVG_PRICE": 2,
        "FORM_DATE": "2019-09-06",
    }
    ex = exchange("sse", [r, dict(r, FORM_DATE="2019-09-07")])
    assert len(ex) == 1
    assert link(ex, {})[0][-1] is None
    for d in ["2019-09-04", "2019-09-09"]:
        assert link(ex, {next(iter(ex)): d})[0][-1] == max(d, "2019-09-06")


def test_one_day():
    assert not window([row(7, 8), row(7, 8, 200)], 8, 8, 11)["repeat"]
    assert window([row(7, 8), row(7, 9, 200)], 9, 9, 11) is None


def test_future():
    a = [row(7, 8), row(10, 11)]
    assert window(a, 11, 11, 10) == window(
        [*a, row(9, 12, -100), row(12, 12)], 11, 11, 10
    )
    assert window([*a, row(9, 11, -100)], 11, 11, 10) is None
    assert window([row(7, 11), row(10, 10)], 11, 11, 10) is None


def test_window_edges():
    assert window([row(1, 2), row(19, 20)], 20, 20, 10)["repeat"]
    assert not window([row(1, 2), row(19, 21)], 21, 21, 10)["repeat"]
    assert not window([row(10, 13), row(12, 13)], 13, 13, 10)["S"]


def test_adjusted():
    x = window([row(1, 2), row(3, 4, 200, 600, 2)], 4, 4, 10)
    assert x["H"] and x["B"] and x["S"] and not x["L"]
    assert x["price_ratio"] == pytest.approx(10 / 11 - 1)
    x = window([row(1, 2), row(3, 4, 200, 500, 2)], 4, 4, 10)
    assert x["L"] and not x["H"] and not x["B"]
    x = window([row(1, 2, factor=np.nan), row(3, 4)], 4, 4, 10)
    assert not any(x[k] for k in "HLB")


def test_follow():
    a = pd.DataFrame(
        {"code": ["X", "X", "Y", "Y"], "who": ["A", "B", "A", "B"], "t": [5] * 4}
    )
    f = a.assign(shares=100, i=[15, 16, 6, 5])
    assert subsequent(a, f) == [True, False, True, False]


def test_no_leak():
    d = pd.Timestamp("2018-05-03")
    a = pd.DataFrame(
        [
            {
                "who": "A",
                "day": d,
                "date": d,
                "buy": pd.Timestamp("2018-05-04"),
                "t": 5,
                "code": "X",
                "repeat": True,
            }
        ]
    )
    assert "who" not in choose(a)


def test_reconcile():
    tests = json.loads((HERE / "results.json").read_text())["tests"]
    e = pd.read_csv(HERE / "events.csv.gz")
    f = pd.read_csv(HERE / "orders.csv.gz")
    assert "who" not in e and "again" not in e
    assert not e.duplicated(["code", "buy"]).any()
    for k in RULES:
        r = tests[k]
        u = e[e[k]].dropna(subset=REFS)
        assert r["net"] == pytest.approx(u.groupby("buy").net.mean().mean())
        for delay, account in enumerate(["account", "late_account"]):
            p = f[(f.rule == k) & (f.delay == delay)]
            assert p.pnl.sum() == pytest.approx(r[account]["net_profit"], abs=0.0001)
            assert p.shape[0] == r[account]["counts"]["buys"]
