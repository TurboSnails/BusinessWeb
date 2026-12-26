import json
from itertools import combinations

import numpy as np
import pandas as pd
import pytest

from control244 import RULES, batch, daily, dd, weights
from timing244 import explain
from traces244 import HERE, OLD, read
from volume_table import rows


def test_volume_report():
    assert len(rows()) == 8


@pytest.mark.parametrize(("n", "k"), [(1, 1), (4, 2), (5, 3), (5, 5)])
def test_all_allocations(n, k):
    amt = np.arange(1, k + 1) * 100
    w = weights(amt, n)
    assert len(np.unique(w, axis=0)) == len(w)
    assert np.all(w.sum(1) == sum(amt))
    assert np.allclose(w.mean(0), sum(amt) / n)
    assert np.all(np.sort(w, axis=1)[:, -k:] == amt)


def test_unavailable():
    a = pd.DataFrame({"day": ["2020-01-01"], "S": [False], "N": [False]})
    for prefix in ["S", "N"]:
        for mode in ["main", "later", "double", "worst"]:
            a[prefix + "_" + mode] = 0.0
    z = daily(a, "S")
    assert z.main.iloc[0] == 0 and z.random.iloc[0] == 0


def test_match_added_and_overlap():
    trades = pd.DataFrame(
        {
            "code": ["A", "B", "B", "C"],
            "paid": [100, 200, 300, 500],
            "received": [110, 160, 330, 500],
        }
    )
    curves = {i: np.array([v]) for i, v in enumerate([105, 175, 320, 510])}
    held, p, s = batch(trades.iloc[:2], trades.iloc[2:], curves, 0, 1)
    assert s["pool"] == 3 and held[0, 0] == 280
    assert p[0] == pytest.approx(-30) and s["expected"] == pytest.approx(-10)
    assert s["choice"] == pytest.approx(-5) and s["size"] == pytest.approx(-15)


def test_dd():
    np.testing.assert_allclose(
        dd(np.array([[100, 120, 90, 140], [100, 80, 100, 110]])), [-0.25, -0.2]
    )


def test_quota_direct_enumeration():
    e = read("events")
    z = read("daily", HERE).set_index(["rule", "day"])
    for (book, day), g in e.groupby(["book", "day"]):
        candidates = g[g.N].N_main.tolist()
        for flag in "SR":
            k = int(g[flag].sum())
            ref = np.mean([sum(c) / len(g) for c in combinations(candidates, k)])
            r = z.loc[book + flag, day]
            assert r.random == pytest.approx(ref)
            assert r.main == pytest.approx(g[flag + "_main"].sum() / len(g) - ref)


def test_match_direct():
    f = read("fills")
    lookup = {
        (k, b, s): dict(zip(g.code, g.received / g.paid - 1, strict=True))
        for (k, b, s), g in f.groupby(["rule", "buy", "sell"])
    }
    for r in read("groups", HERE).itertuples():
        matches = (
            lookup.get((r.rule[0] + "N", r.buy, r.sell), {})
            | lookup[r.rule, r.buy, r.sell]
        )
        assert len(matches) == r.pool
        assert r.expected == pytest.approx(np.mean(list(matches.values())) * r.paid)
        assert r.actual - r.expected == pytest.approx(r.choice + r.size, abs=1e-8)


def test_paths_and_resampling():
    stats = json.loads((HERE / "results.json").read_text())
    old = json.loads((OLD / "results.json").read_text())
    sim = read("sim", HERE)
    for k in RULES:
        z = sim[sim.rule == k]
        assert len(z) == 9999
        m = stats["money"][k]
        assert m["cash_floor"] > 0
        assert m["pnl"]["actual"] == pytest.approx(old["accounts"][k]["nav"] - 1e6)
        assert m["dd"]["actual"] == pytest.approx(old["accounts"][k]["dd"])
        for f in ("pnl", "dd"):
            np.testing.assert_allclose(
                z[f].quantile([0.025, 0.5, 0.975]), m[f]["interval"]
            )


def test_covariance():
    for _, g in read("daily", HERE).groupby("rule"):
        s, a = explain(g)
        assert s["between"] + s["within"] == pytest.approx(
            np.cov(a.rate, a["all"], ddof=0)[0, 1]
        )
        assert (
            abs(
                a.groupby([g.day.str[:4], g.n])
                .apply(lambda x: (x.rate - x.local).sum())
                .abs()
                .max()
            )
            < 1e-10
        )


def test_report():
    from report244 import render

    assert render() == (HERE / "RESULTS.md").read_text()
