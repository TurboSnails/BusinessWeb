import gzip
import json
from bisect import bisect_right
from datetime import timedelta

import numpy as np
import pandas as pd
import pytest

from check222 import rotate
from stats222 import windows
from windows222 import FEE, HERE, MAIN, STOP, etf, inputs, matching, trade


def read(name):
    return json.loads((HERE / name).read_text())


def test_splits_and_entitlement():
    v = [etf.Bar(100, 100, 100) for _ in range(7)]
    v[0].cash = 1.0
    v[1] = etf.Bar(50, 50, 50, split=2)
    for j in range(2, 6):
        v[j] = etf.Bar(50, 50, 50)
    v[5] = etf.Bar(49, 49, 49, cash=1.0)
    r = trade(v, 0)
    assert r["gross"] == 0 and r["dividend"] == 2 and r["shares"] == 2
    assert r["net"] == pytest.approx((1 - FEE) / (1 + FEE) - 1)


def test_delayed_and_limit():
    v = [etf.Bar(100, 100, 100) for _ in range(7)]
    v[0].op = 109.5
    assert not trade(v, 0)["filled"]
    v[0].op = 100
    v[5].op = 90.5
    a = trade(v, 0)
    assert a["end"] == 6 and a["gross"] == 0
    v[6].op = None
    with pytest.raises(ValueError):
        trade(v, 0)


def test_timing_and_month_alignment():
    days, _, ann = inputs()
    assert len(ann) == 28 and ann[-1]["announced"] == STOP
    dates = pd.DatetimeIndex(days)
    for r in ann[:-1]:
        i = bisect_right(days, r["announced"])
        anchor, p = matching(days, i)
        assert p[0] == i
        for j in p[1:3]:
            u = j - (i - anchor)
            assert days[u][:7] != days[u + 1][:7]
            assert (
                abs(
                    dates[u].to_period("M").ordinal
                    - dates[anchor].to_period("M").ordinal
                )
                == 1
            )
        for j, n in zip(p[3:], [14, 28], strict=True):
            assert (
                dates[j - 1].date()
                < dates[i].date() - timedelta(days=n)
                <= dates[j].date()
            )
        assert min(abs(i - j) for j in p[1:]) >= 5


def test_control_weights_and_cash():
    v = windows()
    legs = pd.read_csv(HERE / "legs.csv.gz", dtype={"code": str})
    assert len(legs) == 594 and len(v) == 54
    assert legs.filled.all() and (legs.end - legs.start == 5).all()
    assert (legs.dividend > 0).sum() == 1
    np.testing.assert_allclose(
        legs.day + legs.night + legs.later + legs.fee, legs.net, atol=1e-13
    )
    for t in v.itertuples():
        h = legs[legs.announced == t.announced]
        assert h[h.label == "sync"].gross.mean() == pytest.approx(t.other)
        z = h[h.code == t.code]
        for shift in [0, 1]:
            a = z[z["shift"] == shift].set_index("label")
            assert a.loc["event", "net"] == pytest.approx(t.late if shift else t.net)
            assert a.loc[["prev_month", "next_month"], "gross"].mean() == pytest.approx(
                t.late_A if shift else t.A
            )
            assert a.loc[["week2", "week4"], "gross"].mean() == pytest.approx(
                t.late_B if shift else t.B
            )


def test_account():
    data = json.loads(gzip.decompress((HERE / "accounts.json.gz").read_bytes()))
    assert data["days"][-1] == STOP
    for k, book in data["funds"].items():
        df = windows()
        f = df[df.code == k].set_index("entry")
        cash = 1e6
        for a in book["orders"]:
            t = f.loc[a["entry"]]
            assert a["qty"] % 100 == 0 and a["qty"] > 0 and t.buy <= a["cap"]
            assert a["qty"] * a["cap"] * (1 + FEE) <= cash
            assert a["pnl"] == pytest.approx(a["cost"] * t.net)
            cash += a["pnl"]
            assert cash == pytest.approx(book["nav"][data["days"].index(a["exit"])])
        assert cash == pytest.approx(book["summary"]["nav"])
        assert book["summary"]["maxdd"] == pytest.approx(
            min(np.array(book["nav"]) / np.maximum.accumulate(book["nav"]) - 1)
        )


def test_periods():
    f = windows()
    for k, r in read("results.json")["tests"].items():
        x = f[f.code == k]
        assert r["n"] == 27 and r["groups"]["later"]["n"] == 6 and not r["watch"]
        assert len(x[x.period == "seen"]) == (17 if k == "510300" else 16)
        assert set(x.loc[x.period == "later", "entry"]) == set(
            x.loc[x.announced > "2023-11", "entry"]
        )
        assert r["tests"]["A"]["patterns"] == 16384
        assert r["tests"]["B"]["p"] == read("verify.json")[k]["p"]["B"]


def test_tail_excluded_and_reconciled():
    t = read("extra.json")
    assert len(t) == 2 and len(windows().query("announced==@STOP")) == 0
    for r in t:
        assert r["entry"] == "2026-11-30" and r["exit"] == "2026-12-07"
        other = read("inputs.json")["quotes"][r["code"]]["sina_open"]
        assert other[r["entry"]] == r["buy"] and other[r["exit"]] == r["sell"]


def test_rotations():
    assert rotate(11, 1) == 12 and rotate(11, 2) == 1
    a = pd.read_csv(HERE / "placebos.csv")
    assert len(a) == 288 and (~a.filled).sum() == 2
    assert a.groupby(["year", "shift"]).size().eq(4).all()
    assert a[a["shift"] == 0].net.mean() == pytest.approx(
        read("check.json")["calendar"]["actual"]
    )


def test_trimming():
    f = windows()
    for k in MAIN:
        x = f[f.code == k]
        r = read("results.json")["tests"][k]
        for ref in ["A", "B"]:
            assert r["tests"][ref]["trim"] == pytest.approx(
                (x.net - x[ref]).nsmallest(25).mean()
            )


def test_offline_view():
    from render222 import render

    assert (HERE / "viewer.html").read_text() == render()
    assert "DATA_HERE" not in render()
