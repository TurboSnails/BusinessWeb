"""Checks against archived data and synthetic edge cases."""

import json
from decimal import Decimal as D

import numpy as np
import pandas as pd
import pytest
from audit333 import fill, payments
from data333 import HERE, PERIODS, data, panel, windows
from inverse333 import account, execute


@pytest.fixture(scope="module")
def source():
    return data(panel(), "BTC")[:2]


def test_threshold_and_calendar(source):
    d, m = source
    v = d.copy()
    v.iloc[:2, 0] = [36000, 36001]
    w = windows(v, m, PERIODS["main"], "normal")
    assert list(w.active.head(2)) == [False, True]
    assert w.index[-1] == pd.Timestamp("2026-06-19")
    assert np.isclose(w.flow.iloc[0], v.flow.iloc[1:11].sum(), atol=1e-16, rtol=0)
    assert w.high.iloc[0] == m.b.loc["2020-09-01 17":"2020-09-11 17"].max()
    assert len(windows(v, m, PERIODS["post"], "normal")) == 143


def test_quotes_and_delay(source):
    w = windows(*source, PERIODS["main"], "normal")
    assert execute("BTC", w.loc["2020-12-21"], allow_delay=True) is None
    assert execute("BTC", w.loc["2020-12-11"]) is None
    delayed = execute("BTC", w.loc["2020-12-11"], allow_delay=True)
    assert (
        delayed["delayed"]
        and delayed["exitPrice"] == source[0].loc["2020-12-21", "spot1095"]
    )
    assert windows(*source, PERIODS["main"], "delay").notna().all().all()


def test_rounding_and_fees(source):
    w = windows(*source, PERIODS["main"], "normal")
    r = w.iloc[0].copy()
    a = execute("BTC", r, 9999.0)
    assert a["face"] == 3400 and 0 <= a["buyCoin"] - 3400 / r.ref < 0.00001
    assert a["pnl"] > execute("BTC", r, 9999.0, 2)["pnl"]
    r.F *= 1.04
    assert execute("BTC", r, 9999.0)["buyCoin"] == a["buyCoin"]
    r.S *= 4
    with pytest.raises(AssertionError):
        execute("BTC", r)


def test_cannot_reenter_on_exit(source):
    w = windows(*source, PERIODS["main"], "normal").iloc[:12].copy()
    w["active"] = True
    trades, _ = account("BTC", w, 1)
    assert [t["day"] for t in trades] == ["2020-09-01", "2020-09-12"]
    assert trades[1]["capital"] == trades[0]["nav"]


def test_direction_and_deadline():
    tape = {
        ("BTC", "perp", "d", m): tuple(map(D, [349, 700, 150, 300]))
        for m in [1190, 1195]
    }
    val, t, rows = fill(tape, "BTC", "d", "perp", True, 1190, D(2), True)
    assert val == 4 and t == 1200 and len(rows) == 2
    with pytest.raises(AssertionError):
        fill(tape, "BTC", "d", "perp", False, 1190, D(3), True)


@pytest.fixture(scope="module")
def ledger():
    return (
        payments(),
        pd.read_csv(HERE / "events.csv.gz"),
        json.loads((HERE / "results.json").read_text()),
        json.loads((HERE / "audit.json").read_text()),
    )


@pytest.mark.parametrize("c", ["BTC", "ETH"])
def test_independent_dates_and_hac(ledger, c):
    p, events, results, _ = ledger
    e = events[(events.coin == c) & (events["mode"] == "normal")].copy()
    days = pd.to_datetime(e.day)
    assert [sum(a for a, _ in p[c, d.date()]) > D(".00036") for d in days] == list(
        e.active
    )
    z = e[e.period == "main"]
    r = results[c]["main"]
    assert not e[e.period == "post"].active.any()
    assert r["watch"] and r["holm"] == 0.0001
    u = []
    for flag in [True, False]:
        a = z[z.active == flag]
        mu = a.net.mean()
        scores = ((a.net - mu) / len(a)).groupby(a.day.str[:7]).sum()
        u.append(
            scores.reindex(
                pd.period_range("2020-09", "2026-06", freq="M").astype(str),
                fill_value=0,
            ).to_numpy()
        )
    for k, s in [("net", u[0]), ("spread", u[0] - u[1])]:
        # HAC6 with Bartlett weights equals sum of squared rolling 7-month sums / 7
        se = np.sqrt(np.sum(np.convolve(s, np.ones(7)) ** 2) / 7)
        assert np.isclose(r[k]["t"], r[k]["mean"] / se)
        assert r[k]["replicates"] == 19999


@pytest.mark.parametrize("c", ["BTC", "ETH"])
def test_sequenced_orders(ledger, c):
    _, _, results, audit = ledger
    a = audit[c]
    b = results[c]["main"]["modes"]["normal"]["book"]
    assert len(a["orders"]) == b["n"]
    assert np.isclose(sum(t["baseline"] for t in a["orders"]), b["profit"])
    for t in a["orders"]:
        r = t["records"]
        for leg in r.values():
            assert all(
                size <= volume / 100 + 1e-10 and minute < 1200
                for minute, size, _, volume in leg
            )
        assert r["spotBuy"][-1][0] < r["short"][0][0]
        assert r["cover"][-1][0] < r["spotSell"][0][0]
        assert sum(j[1] for j in r["short"]) == sum(j[1] for j in r["cover"])
