"""Reprice with pandas directly from quotes, independent of main engine."""

import gzip
import json

import numpy as np
import pandas as pd
import pytest
import run321 as engine
from scipy.stats import t
from statsmodels.api import OLS
from statsmodels.stats.multitest import multipletests

BASE = engine.HERE
DATA = engine.DATA


def load(p):
    with gzip.open(p) as f:
        return json.load(f)


DETAIL = load(BASE / "nights.json.gz")
SUMMARY = json.loads((BASE / "results.json").read_text())["results"]


def test_dates():
    fed = json.loads((BASE / "fed.json").read_text())
    actual = sorted(d for page in fed for d in page["sep"] if d < "2026-12")
    meetings = DETAIL["SPY"]["meetings"]
    assert actual == [r["date"] for r in meetings if r["sep"]]
    assert len(actual) == 54 and len(meetings) == 110
    assert sum(r["bls"] and r["sep"] for r in meetings) == 9
    assert "2020-03-18" not in [r["date"] for r in meetings]


@pytest.mark.parametrize("asset", ["SPY", "IEF", "TLT"])
def test_replay(asset):
    src = load(DATA / (asset + ".json.gz"))
    q = pd.DataFrame.from_dict(src["rows"], orient="index").sort_index()
    q = q[q[4] > 0]
    div = (
        dict(src["events"]["dividends"])
        if asset == "SPY"
        else load(DATA / "cash.json.gz")[asset]["div"]
    )
    dividends = pd.Series(div).reindex(q.index, fill_value=0)
    buy = q[1].shift()
    dates = [
        d
        for d in json.loads(engine.FOMC.read_text())["dates"]
        if "2013" <= d < "2026-11-28"
    ]

    def ret(f):
        return (q[0] * (1 - f) + dividends - buy * (1 + f)) * 10000 / (buy * (1 + f))

    gross = ret(0)
    net = ret(0.0005)
    calendar = pd.to_datetime(gross.index)
    events = DETAIL[asset]["meetings"]
    sep = [r for r in events if r["sep"]]
    days = [r["date"] for r in sep]
    ref = SUMMARY[asset]
    ctrl = {}
    for r, d in zip(events, dates, strict=True):
        ts = pd.Timestamp(d)
        assert r["entry"] == q.index[q.index.get_loc(d) - 1]
        assert d == r["date"]
        ordinary = gross[
            (calendar.year == ts.year)
            & (calendar.month == ts.month)
            & (calendar.weekday == ts.weekday())
            & ~gross.index.isin(dates)
        ]
        assert list(ordinary.index) == r["peers"]
        ctrl[d] = ordinary.mean()
        np.testing.assert_allclose(
            [gross[d], net[d], ctrl[d]], [r["gross"], r["net"], r["B"]], atol=1e-8
        )
    alts = [d for d in dates if d not in days]
    baseline = pd.Series(
        {d: gross[[s for s in alts if s[:4] == d[:4]]].mean() for d in days}
    )
    adj = gross - pd.Series(ctrl)
    delta = adj[days] - [adj[[s for s in alts if s[:4] == d[:4]]].mean() for d in days]
    np.testing.assert_allclose(delta, [r["adjusted"] for r in sep], atol=1e-8)
    for key, b in [("A", baseline), ("B", pd.Series(ctrl)[days])]:
        y = net[days] - b
        fit = OLS(y, np.ones(len(y))).fit(
            cov_type="cluster",
            cov_kwds={"groups": pd.to_datetime(days).year},
            use_t=True,
        )
        test = ref["tests"][key]
        assert fit.tvalues.iloc[0] == pytest.approx(test["t"])
        assert t.sf(fit.tvalues.iloc[0], 13) == pytest.approx(test["p"])
        for mode, idx in [
            ("pre", days[:24]),
            ("post", days[24:]),
            ("all", days),
            ("trim", net[days].nsmallest(49).index),
            ("stress", days),
            ("clean", [r["date"] for r in sep if not r["bls"]]),
        ]:
            z = ret(0.001) if mode == "stress" else net
            assert (z[idx] - b[idx]).mean() == pytest.approx(
                ref["summary"][mode]["diff" + key]
            )
    values = [100000]
    for d, trade in zip(days, ref["account"]["trades"], strict=True):
        size = int(values[-1] / (buy[d] * 1.0005))
        value = values[-1] - size * buy[d] * 0.0005
        end = value + size * (q.at[d, 0] * 0.9995 + dividends[d] - buy[d])
        assert trade["shares"] == size and trade["equity"] == pytest.approx(end)
        values.extend([value, end])
    assert min(values / np.maximum.accumulate(values) - 1) * 10000 == pytest.approx(
        ref["account"]["mdd"]
    )


def test_cost_and_rejection():
    assert engine.net({"buy": 100, "sell": 99, "div": 1}, 0) == 0
    assert engine.net({"buy": 100, "sell": 99, "div": 1}, 10) == pytest.approx(
        -19.9 / 1.001
    )
    with pytest.raises(ValueError):
        engine.quote({"d": [10, 12, 11, 9, 100, None]}, "d", 1)


def test_holm():
    rows = {i: {"p": p, "checks": {}} for i, p in enumerate([0.035, 0.009, 0.034])}
    engine.holm(rows)
    np.testing.assert_allclose(
        [r["holm"] for r in rows.values()],
        multipletests([0.035, 0.009, 0.034], method="holm")[1],
    )
    assert not any(v["observe"] for v in SUMMARY.values())


def test_time_evidence():
    headers = json.loads((BASE / "times.json").read_text())
    assert [r["date"] for r in headers] == [
        r["date"] for r in DETAIL["SPY"]["meetings"] if r["sep"]
    ]
    for r in headers:
        if r["date"] < "2016":
            assert r["header"] == "For immediate release"
        else:
            assert r["header"] in {
                "For release at 2:00 p.m. EDT",
                "For release at 2:00 p.m. EST",
            }
