import json

import numpy as np
import pandas as pd
import pytest
from intraday338 import CLOCK, HERE, RULES, correction, inference, load, panel, simulate


@pytest.fixture(scope="module")
def d():
    return panel(load(HERE / "quotes.json.gz"), "511990")


def test_bid(d):
    z = d.iloc[:2].copy()
    z["openO"] = 100000
    z["bidL"] = [99995, 99994]
    q = simulate(z, "511990BX")
    assert q.buy.tolist() == [0, 99995] and q.net.iloc[0] == 0
    assert q.repo.iloc[0] == q.control.iloc[0]


def test_ask(d):
    z = d.iloc[:2].copy()
    z["openO"] = 100000
    z["earlyH"] = [100006, 100007]
    z["lateO"] = 99997
    q = simulate(z, "511990AY")
    assert q.sell.tolist() == [99996, 100006]
    assert q.target.tolist() == [False, True]
    assert simulate(z, "511990AY", "double").target.tolist() == [False, False]


def test_clock(d):
    z = d.iloc[:3].copy()
    z["lateO"] = 99990
    a = simulate(z, "511990AX")
    z["lateO"] = 100000
    z["earlyH"] = 200000
    b = simulate(z, "511990AX")
    assert a.equals(b)
    assert (simulate(z, "511990AX", "blocked").repo == 0).all()


def test_cost(d):
    z = d.iloc[:4].copy()
    z["openO"] = 100000
    z["earlyO"] = 100002
    assert (simulate(z, "511990AX", "base").etf == 0).all()
    assert (simulate(z, "511990AX", "flat").etf == -1000).all()
    assert (simulate(z, "511990AX", "commission").etf == -2000).all()


def test_books():
    b = pd.read_csv(HERE / "ledger.csv.gz")
    assert not b.duplicated(["rule", "mode", "day"]).any()
    r = json.loads((HERE / "results.json").read_text())
    orig = pd.read_csv(CLOCK / "ledger.csv.gz")
    ps = {}
    for key in RULES:
        a = b[b.rule == key]
        assert len(a[a["mode"] == "all"]) == 997
        for mode, g in a.groupby("mode"):
            s = r[key]["checks"][mode]
            assert (g.net == g.etf + g.repo - g.control).all()
            assert s["trades"] == g.bought.sum() and np.isclose(
                s["gain"], g.net.sum() / 100
            )
            assert np.isclose(s["bp"], g.net.sum() * 0.365 / 1.1 / g.span.sum())
        main = a[a["mode"] == "base"]
        assert len(main) == 988 and main.free.min() >= 0
        assert np.array_equal(main.control, orig.H13_cents)
        q = inference(main.net.to_numpy(), main.span.to_numpy())
        ps[key] = q["p"]
        assert np.isclose(q["t"], r[key]["stats"]["t"])
    for k, p in correction(ps).items():
        assert np.isclose(r[k]["holm"], p)


def test_paths():
    audit = json.loads((HERE / "audit.json").read_text())
    a = pd.read_csv(HERE / "paths.csv")
    for k, g in a.groupby("rule"):
        t = audit["details"][k]
        for c in ["auction", "zero", "sina", "qq"]:
            assert g[c].sum() == t[c]
        assert np.array_equal(g.qq, g.sina)
        if k.endswith("AX"):
            assert t["zero"] - t["auction"] == t["auction"] - t["base"] == 98800
        if k[-2] == "B":
            assert t["auction"] == t["base"]


def test_rebuild_hour(d):
    assert d.known.all()
    assert d[d.has5].price5.all() and d[d.has30].price30.all()
