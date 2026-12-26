import hashlib
from types import SimpleNamespace

import numpy as np
import pandas as pd
import pytest

from audit228 import lagged
from check228 import main as check_docs
from run228 import align
from source228 import HERE, RULES, classify, labels, normalize, read, sample


@pytest.mark.parametrize(
    "title,expected",
    [
        ("股东提前终止减持股份计划的公告", "stop"),
        ("董事减持计划提前终止暨实施完毕的公告", "stop"),
        ("股东终止减持计划的公告", "ambiguous"),
        ("员工持股计划减持完毕暨提前终止的公告", "other"),
        ("股东提前终止减持计划及新计划预披露公告", "mixed"),
        ("股东减持计划提前实施完毕的公告", "complete"),
        ("股份减持计划提前结束公告", "ambiguous"),
    ],
)
def test_filter(title, expected):
    assert classify("000001", title) == expected


def test_timing_and_deduplication():
    a = normalize(
        {
            "id": "2",
            "title": "股东提前终止减持计划的公告",
            "stock": "600001",
            "path": "finalpage/2019-08-03/2.PDF",
            "stamp": "2019-08-02T00:00:00+08:00",
        }
    )
    assert a["date"] == "2019-08-03"
    assert sample(a) == (hashlib.sha256(b"2").digest()[0] < 32)
    m = SimpleNamespace(
        days=pd.to_datetime(["2019-08-02", "2019-08-05"]), codes=pd.Index(["600001"])
    )
    z = align([a, {**a, "id": "1"}], m)
    assert z.id.tolist() == ["1", "2"] and z.duplicate.tolist() == [False, True]
    assert (z.buy == pd.Timestamp("2019-08-05")).all()


def test_marker():
    assert labels("stop", "控股股东提前终止") == {
        "A": True,
        "N": False,
        "C": True,
        "F": False,
    }
    assert not labels("complete", "控股股东")["C"]


def test_p2():
    v = np.array([6, 10, 5, 10, 5, 10, 5, 10, 5, 10, 5.0], float)
    signs = np.array([0] + [1, -1] * 5)
    assert lagged(v, signs)
    assert not lagged(20 - v, signs)
    v[0] = np.nan
    assert not lagged(v, signs)


def test_documents():
    check_docs()
    r = read(HERE / "check.json")
    assert sum(r["manual"]["V71"].values()) == 71
    assert r["distinct"] >= 175


def test_frozen_dates_and_returns():
    f = pd.read_csv(HERE / "events.csv.gz", dtype={"code": str})
    d = read(HERE / "results.json")["tests"]
    assert (
        (f.buy > f.date).all()
        and (f.day <= f.date).all()
        and f.buy.max() < "2023-11-01"
    )
    assert not f.duplicated(["buy", "code"]).any()
    assert not (f.C & f.N).any() and (f.A == (f.C | f.N)).all()
    assert (f.V == (f.A & f.p2)).all()
    assert (f.D == (f.A & (f.ret20 <= -0.1))).all()
    for k in RULES:
        use = f[f[k]].dropna(subset=["style", "industry", "tape"])
        daily = use.groupby("buy").net.mean()
        assert daily.mean() == pytest.approx(d[k]["net"], abs=1e-10)
        assert len(daily) == d[k]["dates"] and len(use) == d[k]["matched"]
        assert use.loc[use.status == 1, "net"].eq(0).all()


def test_account_paths():
    o = pd.read_csv(HERE / "orders.csv.gz", dtype={"code": str})
    h = pd.read_csv(HERE / "curves.csv.gz")
    stats = read(HERE / "results.json")["tests"]
    assert h.date.min() == "2017-05-31" and h.date.max() == "2023-09-28"
    for (k, lag), curve in h.groupby(["rule", "delay"]):
        t = o[(o.rule == k) & (o.delay == lag)]
        a = stats[k]["late_account" if lag else "account"]
        assert (t.raw_open <= t.budgeted_limit).all() and (t.sell > t.buy).all()
        assert len(t) == a["counts"]["buys"]
        assert curve.nav.iloc[-1] == pytest.approx(1e6 + t.pnl.sum(), abs=1e-5)
        assert a["maxdd"] == pytest.approx((curve.nav / curve.nav.cummax() - 1).min())
        assert t.groupby("buy").size().max() <= 5
        assert curve.exposure.min() >= 0 and curve.exposure.max() <= 1
