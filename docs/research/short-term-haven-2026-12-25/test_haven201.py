"""Replay directly from snapshots without the main decision, order or stats code."""

from math import isclose
from statistics import mean, median

import numpy as np
import pandas as pd
import pytest

from checks201 import audit
from data201 import BASE, HERE, TAPE, read
from haven201 import fill, order, passes


def test_boundaries():
    assert not fill(10, 10.95, 11)["fill"]
    assert fill(10, 10.949, 9.05)["failed"]
    assert fill(10, 10, 9.051)["failed"] is False
    assert fill(10, 10, 9.05)["gross"] == -1
    assert fill(10, 0, 9.05)["net"] == 0
    assert order(1051, 10, 10.5, True) == 100
    assert order(1051, 10, 10.51, True) == 0
    assert order(1051, 10, 10, False) == 0


def test_no_reinvestment_or_phantom_profit():
    q = fill(10, 10, 10)
    assert q["net"] == pytest.approx(-0.0006 / 1.0003)
    assert q["double"] == pytest.approx(-0.0012 / 1.0006)


def test_calendar_from_raw():
    bars = read(BASE / "bars.json.gz")["60"]
    snapshot = pd.read_csv(HERE / "events.csv")
    days = read(BASE / "signals.json.gz")["days"]
    for d in ["2022-11-15", "2023-07-28", "2023-10-17"]:
        assert d not in set(snapshot.date)
    for _, q in snapshot.groupby("asset"):
        assert len(q) == q.date.nunique() == 1000
        for row in q.itertuples():
            j = days.index(row.date) * 4
            assert 80 <= j < 4 * (len(days) - 1)
            m = mean(t[j][4] / t[j][1] - 1 for t in bars.values())
            v = median(
                t[j][5] / median(b[5] for b in t[j - 80 : j : 4]) for t in bars.values()
            )
            assert abs(m - row.stock) < 1e-13
            assert abs(v - row.ratio) < 1e-12
            assert row.group == ("D" if m <= -0.005 else "U" if m >= 0.005 else "N") + (
                "+" if v >= 1 else "-"
            )


@pytest.mark.parametrize("key", ["GD", "GD+", "GD-", "TD", "TD+", "TD-"])
def test_replay(key):
    a = read(TAPE)["518880" if key[0] == "G" else "511260"]
    raw = {x[0]: x[1:] for x in a["60"]}
    short = {x[0]: x[1:] for x in a["30"]}
    q = pd.read_csv(HERE / "events.csv").query("asset == @key[0]").set_index("date")
    results = read(HERE / "results.json")[key]
    logs = read(HERE / "accounts.json.gz")[key]
    signals = q[q.group.str.startswith(key[1:])]
    assert list(signals.index) == [x["date"] for x in logs]
    cash = 1000000.0
    day = []
    for x in logs:
        d = x["date"]
        px = raw[d + " 10:30"][3]
        buy = raw[d + " 14:00"][0]
        sell = raw[d + " 15:00"][0]
        n = int(cash * 10000 / (10003 * px * 105)) * 100
        assert n == x["shares"]
        cash += n * (sell * 9997 - buy * 10003) / 10000
        assert abs(x["cash"] - cash) < 0.000001
        assert x["buy_share"] == n / raw[d + " 14:00"][-1]
        assert x["sell_share"] == n / raw[d + " 15:00"][-1]
        day.append(sell * 9997 / (buy * 10003) - 1)
        if d >= "2024-06-03":
            assert buy == short[d + " 13:30"][0] and sell == short[d + " 14:30"][0]
            assert isclose(
                q.loc[d, "late_net"],
                short[d + " 15:00"][0] * 9997 / (short[d + " 14:00"][0] * 10003) - 1,
                abs_tol=1e-14,
            )
    assert mean(day) == pytest.approx(results["avg"]["net"])
    assert cash - 1e6 == pytest.approx(results["account"]["pnl"])
    assert not passes(results)
    for col, g in [("A", "N"), ("B", "U")]:
        ctrl = q[q.group.str.startswith(g + key[2:])]
        z = [
            -1
            if key[0] == "G" and d == "2026-02-02"
            else raw[d + " 15:00"][0] / raw[d + " 14:00"][0] - 1
            for d in ctrl.index
        ]
        diff = mean(day) - mean(z)
        assert diff == pytest.approx(results[col]["diff"])
        ds = read(BASE / "signals.json.gz")["days"][20:-1]
        w = pd.Series(0.0, index=ds)
        w.loc[signals.index] = (np.array(day) - mean(day)) / len(day)
        w.loc[ctrl.index] = -(np.array(z) - mean(z)) / len(z)
        se = np.linalg.norm(np.convolve(w, np.ones(11))) / np.sqrt(11)
        assert results[col]["t"] == pytest.approx(diff / se)


def test_limit_is_only_a_gold_control():
    check = audit(pd.read_csv(HERE / "events.csv", float_precision="round_trip"))
    assert set(check["sensitivity"]) == {"GD", "GD-"}
    assert check["case"]["floor"] == 9.908 and check["case"]["open"] == 10.355
    assert check == read(HERE / "checks.json")
    assert all(r["diff"] < 0 for g in check["sensitivity"].values() for r in g.values())


def test_holm():
    prior = 0.0
    for i, r in enumerate(
        sorted(read(HERE / "results.json").values(), key=lambda x: x["p"])
    ):
        prior = min(1.0, max(prior, (6 - i) * max(r["A"]["p"], r["B"]["p"])))
        assert r["holm"] == prior
