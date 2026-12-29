"""Synthetic edge cases and offline replication from raw close/dividend streams."""
import json
from datetime import date, timedelta
from math import prod, sqrt
from statistics import mean

import numpy as np
import pytest

import study390 as study


def test_trading_clock():
    days = study.read(study.CALENDAR)["days"]["XNYS"]
    rows = study.windows(days, study.read(study.MEETINGS)["dates"])
    assert len(rows) == 395
    assert rows[0]["release"] == "2002-01-30"
    assert rows[0]["entry"] == "2002-02-11"
    assert "2002-02-18" not in days  # Presidents Day
    assert rows[0]["exit"] == "2002-02-19"
    assert rows[-1]["release"] == "2026-10-28" and rows[-1]["week"] == 2
    assert [r["exit"] for r in rows if r["collision"]] == ["2002-12-10", "2004-12-14"]
    for row in rows:
        assert row["release"] != "2003-09-15"
        assert row["i"] - days.index(row["release"]) == {2: 8, 4: 18}[row["week"]]
        assert row["j"] - row["i"] == row["i"] - days.index(row["refStart"]) == 5
    # A release not yet observed can only change the diagnostic collision flag.
    prefix = study.windows(days, ["2002-11-06"])
    full = study.windows(days, ["2002-11-06", "2002-12-10"])
    assert prefix[1] == dict(full[1], collision=False)


def test_cash_and_fees():
    q = [dict(cl=100, div=d) for d in (5, 1, 0, 0, 0, 2)]
    assert study.change(q, 0, 5) == pytest.approx(300)
    assert study.change(q, 0, 5, study.FEE) == pytest.approx((102.95/100.05 - 1)*10000)


def test_invalid_quote():
    with pytest.raises(ValueError):
        study.tape(["2010-01-01"], {"rows": [[1, 1, 1, 1, 0, 1]], "div": {},
                                    "splits": {}}, "SPY")


def test_account_split_limit_and_frozen_cash():
    days = [(date(2005, 6, 6) + timedelta(days=i)).isoformat() for i in range(13)]
    quotes = [dict(cl=50, div=0, unit=2 if i < 3 else 1) for i in range(13)]
    quotes[2]["div"] = 10
    quotes[11]["cl"] = 53
    orders = [dict(i=1, j=3), dict(i=7, j=8), dict(i=11, j=12)]
    stats = study.book(days, quotes, orders, True)
    first = int(study.START / (105 * (1 + study.FEE)))
    assert orders[0]["filled"] == first
    expected_cash = study.START - first * 100 * 2 * study.FEE
    assert orders[0]["brokerUSD"] == pytest.approx(expected_cash + first * 20)
    assert orders[1]["filled"] == int(expected_cash / (52.5 * (1 + study.FEE)))
    assert orders[2]["filled"] == 0 and stats["fills"] == 2


def test_inference_and_holm():
    rows = [{"release": str(y), "diff": d} for y, d in [(2001, 1), (2001, 3), (2002, 4)]]
    result = study.inference(rows)
    assert result["se"] == pytest.approx(sqrt(2 * 2 * (4/3)**2) / 3)
    assert study.holm(dict(x=.018, y=.014, z=.8)) == pytest.approx(dict(x=.042, y=.042, z=.8))


def test_offline_replication():
    """Build odd/even five-session returns from cash prefix sums, not study.change."""
    days = np.array(study.read(study.CALENDAR)["days"]["XNYS"])
    raw = study.read(study.PRICES)
    meetings = [d for d in study.read(study.MEETINGS)["dates"]
                if days[0] <= d <= days[-1] and d != "2003-09-15"]
    x = (days.searchsorted(meetings)[:, None] + [8, 18]).ravel()
    x = x[x + 5 < len(days)]
    stats = json.loads((study.HERE / "results.json").read_text())["stats"]
    trades = study.read(study.HERE / "trades.json.gz")
    for sym in study.SYMS:
        px = np.asarray(raw[sym]["rows"])[:, 1]
        cash = np.cumsum([raw[sym]["div"].get(d, 0) for d in days])
        net = (px[x+5]*.9995 + cash[x+5] - cash[x]) / (px[x]*1.0005) - 1
        ref = (px[x] + cash[x] - cash[x-5]) / px[x-5] - 1
        s = stats[sym]
        assert np.allclose(net * 10000, [r["net"] for r in trades[sym]], rtol=0, atol=1e-8)
        assert np.allclose(ref * 10000, [r["ref"] for r in trades[sym]], rtol=0, atol=1e-8)
        assert s["diff"] == pytest.approx(mean(net-ref) * 10000)
        assert s["fractional"]["endUSD"] == pytest.approx(prod(1+net) * 100000)
        adj = np.asarray(raw[sym]["rows"])[:, 5]
        adj_diff = (adj[x+5] / adj[x]) * .9995 / 1.0005 - adj[x] / adj[x-5]
        assert s["adjDiff"] == pytest.approx(adj_diff.mean()*10000)
        assert np.sign(s["adjDiff"]) == np.sign(s["diff"])
        assert not s["observe"]


def test_distribution_source_differences():
    rows = study.read(study.HERE / "trades.json.gz")
    oef = next(w for w in rows["OEF"] if w["refStart"] == "2005-12-16")
    assert oef["refDiv"] == .287844
    assert oef["ref"] - oef["adjRef"] == pytest.approx(49.66, abs=.01)
    iwm = next(w for w in rows["IWM"] if w["refStart"] == "2003-12-12")
    assert iwm["refDiv"] == 0
    assert iwm["ref"] - iwm["adjRef"] == pytest.approx(-21.55, abs=.01)
