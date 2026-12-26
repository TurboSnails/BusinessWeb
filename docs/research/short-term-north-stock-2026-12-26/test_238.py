"""Boundary cases and offline cross-checks of the released evidence."""

import json

import numpy as np
import pandas as pd
import pytest

from bounds238 import bounds, pairs, window
from missing238 import interval, read
from run238 import HERE, REFS, RULES, direction, rank_only, source


def result(k):
    return json.loads((HERE / (k + ".json")).read_text())


def test_ranks():
    tape = pd.DataFrame(
        [
            (day, "001", str(i if i or j in (0, 20, 41) else 10), i + 1)
            for j, day in enumerate(pd.date_range("2016-01-01", periods=42))
            for i in range(10)
        ],
        columns=["day", "venue", "code", "place"],
    )
    f = rank_only(tape)
    assert list(f[f["T"]].loc[lambda x: x.code == "0", "F"]) == [True, False, True]
    assert not f[f.session < 5].S.any()
    assert f[f.code == "1"].S.sum() == 38
    assert f.ready.sum() == 220
    assert len(rank_only(tape.iloc[1:])) == 410
    tape.loc[1, "code"] = "0"
    assert len(rank_only(tape)) == 410


def test_rank_is_blind_to_direction():
    f = source()
    r = rank_only(f)
    f[["BUY_AMT", "SELL_AMT"]] = f[["SELL_AMT", "BUY_AMT"]].values
    f["NET_BUY_AMT"] *= -1
    pd.testing.assert_frame_equal(r, rank_only(f))
    assert len(r) == 35780 and r.ready.sum() == 35280
    assert f.groupby(["venue", "day"]).DEAL_AMT.diff().dropna().le(0).all()


def test_zero_inference():
    f = pd.DataFrame(
        {
            "day": 1,
            "code": "600000",
            "venue": "001",
            "SELL_AMT": 10,
            "BUY_AMT": [None, None, 5, 5],
            "DEAL_AMT": [10, 11, 16, 15],
            "NET_BUY_AMT": [-10, -10, -5, -6],
        }
    )
    d = direction(f)
    assert d.one_side.tolist() == [True, False, False, False]
    assert d.signed[0] == -10 and d.signed[1:].isna().all()


def test_quantity():
    b, s, l, h = map(np.array, ([2000, 1010, 500], [1000] * 3, [9] * 3, [11] * 3))
    lower, upper = bounds(b, s, l, h)
    assert lower[0] > 0 and lower[1] < 0 < upper[1] and upper[2] < 0
    assert (lower < b / h - s / l).all() and (upper > b / l - s / h).all()


def test_window_needs_tomorrow_and_consistent_units():
    f = pd.DataFrame(
        {
            "code": "600000",
            "i": [0, 2, 3, 4, 5, 6, 7],
            "lo": 1,
            "hi": 2,
            "amount": [10, 1, 1, 1, 1, 1, -8],
            "factor": 1.0,
        }
    )
    assert window(f, 5, 5).amount.tolist() == [-4]
    f.loc[4, "factor"] = 1.1
    assert window(f, 5, 5).empty
    assert window(f, 3, 0).i.tolist() == [4]


def test_no_zero_filling():
    assert interval("x", [1, 2], {("x", 1): 100}, {1: 60, 2: 10}) == (89, 111, 1)
    assert interval("x", [1, 2], {("x", 1): 100}, {1: 60}) is None
    assert interval("x", [1], {("x", 1): np.nan}, {1: 60}) is None


def test_control_count_after_matching():
    f = pd.DataFrame(
        {
            "code": "600000",
            "day": 1,
            "year": 2020,
            "candle": 1,
            "change": 1,
            "V": [True] + [False] * 5,
            "money": 1,
            "certain": 1,
            "possible": 1,
            "ret": 0.0,
            "trend": [0.0, 0.0, 0.0, 0.0, 0.0, 0.03],
        }
    )
    assert pairs(f, True, True).n.iloc[0] == 5
    f.loc[5, "trend"] = 0.0301
    assert pairs(f, True, True).empty and len(pairs(f, True, False)) == 1


def test_common_subset():
    p = read("pairs_today").merge(read("strict"), on=["day", "code"], validate="1:1")
    assert len(p) == 931 and (p.money_x == p.money_y).all()
    assert p.base_money_x.mean() == pytest.approx(result("coverage")["common"]["base"])
    assert result("direction")["paired"]["difference"] == pytest.approx(
        result("replay")["difference"]
    )
    for period in ["past", "future"]:
        h = result("coverage")[period]["hit"]
        assert h["min"] <= result("bounds")[period]["hit"]["money"] <= h["max"]


def test_simulations():
    events = read("events")
    orders = pd.read_csv(HERE / "orders.csv.gz")
    curves = read("curves")
    assert events.G.equals(events.F & events.V)
    for k in RULES:
        r = result("results")["tests"][k]
        x = events[events[k]].dropna(subset=REFS)
        assert len(x) == r["matched"] and x.day.nunique() == r["dates"]
        assert x.groupby("day").net.mean().mean() == pytest.approx(r["net"])
        for lag, key in enumerate(["account", "delayed_account"]):
            fills = orders[(orders.rule == k) & (orders.delay == lag)]
            nav = curves[(curves.rule == k) & (curves.delay == lag)].nav
            assert len(fills) == r[key]["counts"]["buys"]
            assert nav.iloc[-1] == pytest.approx(r[key]["nav"])
            assert fills.pnl.sum() == pytest.approx(nav.iloc[-1] - 1e6)
