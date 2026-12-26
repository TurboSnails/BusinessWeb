import json

import numpy as np
import pytest

from check220 import neighbors
from stats220 import compare, load
from waiver220 import CUT, DS, HERE, IX, constant, fit, opening, split


def read(name):
    return json.loads((HERE / (name + ".json")).read_text())


def test_pure_equity():
    x = split(100, 102, 107.1, 109, 90, 94.5)
    assert x["rerating"] == pytest.approx(0)
    assert sum(x.values()) == pytest.approx(0.09)


def test_valuation_and_interaction():
    x = opening([100, 105, 109, 115, 110], [10, 10, 9, 9, 11])
    assert x["before_stock"] == 0 and x["before_revalue"] == pytest.approx(0.05)
    assert x["whole_stock"] == pytest.approx(0.1)
    assert x["whole_revalue"] == pytest.approx(110 / 105 - 1 - 0.1)
    assert abs(x["interaction"]) > 0.0001
    assert sum(
        x[n + "_" + k]
        for n in ["first", "middle", "final"]
        for k in ["stock", "revalue"]
    ) == pytest.approx(110 / 105 - 1)


def test_missing_cp():
    assert constant({"a": 2, "b": 2}, ["a", "b"])
    assert not constant({"a": 2, "b": 3}, ["a", "b"])
    assert not constant({"a": 2}, ["a", "b"])


def test_singular():
    assert fit([]) is None
    assert (
        fit([{"initial": 100, "change": 0.05, "premium_1": 0.2, "inner": 0.04}] * 30)
        is None
    )


def test_tolerance():
    m = np.array(
        [[20, 0.05, 0.03], [20.001, 0, 0], [0, 0.051, 0], [0, 0, 0.031], [0, 0, 0.001]]
    )
    assert list(neighbors(m, np.zeros(3))) == [4, 0]
    assert list(neighbors(np.zeros((7, 3)), np.zeros(3))) == list(range(5))


def test_pair_coverage():
    f = compare(load("legs"))
    s = read("results")
    assert not f.id.duplicated().any() and len(f) == 843
    assert f.weight.sum() == pytest.approx(1)
    assert f.contribution.sum() == pytest.approx(s["all"]["excess"])
    assert f.groupby("group").size().to_dict() == {
        "ok": 743,
        "missing": 1,
        "limit": 95,
        "delayed": 4,
    }
    assert f.opening.sum() == 115 and f.stable.sum() == 181
    assert f.loc[f.opening, "entry"].map(lambda d: DS[IX[d] + 5] < CUT).all()


def test_additive_each_leg():
    x = load("legs").query('state=="ok"')
    assert len(x) == 4952
    np.testing.assert_allclose(
        x.gross, x["first"] + x.parity + x.rerating + x.lastgap, atol=1e-13
    )
    np.testing.assert_allclose(x.early, x.early_parity + x.early_rerating, atol=1e-13)
    np.testing.assert_allclose(x.net, x.gross + x.fee, atol=1e-13)
    z = x.dropna(subset=["whole_stock"])
    np.testing.assert_allclose(z.gross, z.whole_stock + z.whole_revalue, atol=1e-13)
    np.testing.assert_allclose(z.jump, z.before_stock + z.before_revalue, atol=1e-13)


def test_neighbors_and_coverage():
    x = load("legs")
    names = x.groupby("entry").code.agg(set).to_dict()
    v = load("check")
    assert v.stock_raw.dropna().size > 0
    assert v[v.stock_raw.notna()].entry.map(lambda d: DS[IX[d] + 5] < CUT).all()
    for r in v.dropna(subset=["peers"]).itertuples():
        keys = r.peers.split()
        assert 1 <= len(keys) == len(set(keys)) <= 5
        assert not set(keys) & names[r.entry]
    assert v.groupby("id").local.count().eq(6).sum() == read("check")["local"]["n"]


def test_portfolio():
    a = load("cash")
    assert (a.cost <= 1e5).all() and len(a) == 779
    np.testing.assert_allclose(
        a.pnl, a["first"] + a.parity + a.rerating + a.lastgap + a.fee, atol=1e-7
    )
    assert a.pnl.sum() == pytest.approx(read("verify")["profit"])
    assert a.groupby("entry").pnl.sum().sort_values().iloc[:-20].sum() == pytest.approx(
        read("results")["cash"]["trim"]["pnl"]
    )


def test_render():
    from render220 import view

    assert (HERE / "viewer.html").read_text() == view()
    assert "DATA_HERE" not in view()
