from datetime import date, timedelta
from types import SimpleNamespace

import numpy as np
import pandas as pd
import pytest

from replay233 import p2, repeated, trade
from run233 import HERE, RULES, align, first_only, recurrence
from source233 import classify, normalize, read, source
from verify233 import frame, main


@pytest.mark.parametrize(
    "title,group",
    [
        ("控股股东被动减持进展公告", "active"),
        ("持股5%以上股东可能被动减持的预披露公告", "warning"),
        ("股东被动减持计划期限届满公告", "finish"),
        ("股东被动减持进展暨后续预披露公告", "mixed"),
        ("股东被动减持司法拍卖公告", "exclude"),
        ("股东被动减持计划过半未减持的公告", "active"),
    ],
)
def test_titles(title, group):
    assert classify("000001", title) == group


def test_clock():
    x = normalize(
        {
            "id": "2",
            "stock": "002575",
            "title": "控股股东被动减持公告",
            "stamp": "2018-10-26T00:00:00+08:00",
            "path": "finalpage/2018-10-27/2.PDF",
        }
    )
    m = SimpleNamespace(
        days=pd.to_datetime(["2018-10-26", "2018-10-29"]), codes=pd.Index(["002575"])
    )
    a = align([x, {**x, "id": "1"}], m)
    assert a.id.tolist() == ["1", "2"] and a.duplicate.tolist() == [False, True]
    assert a.weekend.all() and a.buy.eq(pd.Timestamp("2018-10-29")).all()


def test_repeats_and_spacing():
    d = date(2019, 6, 6)
    assert not repeated([d], d) and repeated([d - timedelta(days=60)], d)
    assert not repeated([d - timedelta(days=61)], d)
    x = pd.DataFrame(
        {
            "code": ["a"] * 4,
            "date": pd.to_datetime(
                [d, d, d + timedelta(days=60), d + timedelta(days=121)]
            ),
            "group": ["active"] * 4,
            "t": [1, 15, 21, 22],
            "id": list("abcd"),
        }
    )
    assert recurrence(x).interval.fillna(-1).tolist() == [-1, -1, 60, 61]
    assert first_only(x).id.tolist() == ["a", "c"]


def test_p2_and_missing():
    v = np.array([20] + [10, 20] * 5, dtype=float)
    assert p2(v, [-1, 1] * 5) and not p2(v, [1, -1] * 5)
    v[0] = np.nan
    assert not p2(v, [-1, 1] * 5)


def test_fill_limits():
    m = SimpleNamespace(
        last=30,
        buy=np.ones((31, 1), bool),
        o=np.ones((31, 1)),
        c=np.ones((31, 1)),
        slip=np.zeros((31, 1)),
        rb=np.zeros(31),
        rs=np.zeros(31),
        next_sell=np.full((31, 1), 31),
    )
    assert trade(m, 0, 0) == (0.0, "stuck")
    m.next_sell[30, 0] = 30
    m.o[30, 0] = 2.0
    assert trade(m, 0, 0) == (1.0, "late")
    m.buy[0, 0] = False
    assert trade(m, 0, 0) == (0.0, "miss")


def test_independent_and_books():
    main()
    z = read(HERE / "verified.json")
    assert set(z["held"]) == {"A", "U"} and z["held"]["U"]["exclude"] < 0
    assert sum(z["volume"].values()) == 42


def test_no_future():
    a = frame("selection.csv.gz")
    x = frame("events.csv.gz")
    assert not x.duplicated(["code", "buy"]).any() and (x.buy > x.date).all()
    assert x.buy.max() < "2023-11-01" and set(x.id) == set(a[a.eligible].id)
    assert x[["A", "W", "F"]].sum(axis=1).eq(1).all()
    assert (x.V == (x.A & x.p2)).all() and (
        x.U == (x.A & (x.relative > 0) & (x.amount_ratio >= 1.5))
    ).all()
    assert len(a) == sum(
        z["group"] in ("warning", "active", "finish") for z in source()[0]
    )
    follow = frame("followup.csv.gz")
    assert follow.date.max() <= "2023-07-12"
    assert follow.groupby("group").again.sum().to_dict() == {
        "active": 336,
        "finish": 28,
        "warning": 124,
    }


def test_sensitivity():
    a = read(HERE / "audit.json")
    r = read(HERE / "results.json")["tests"]
    for k in RULES:
        assert np.isclose(a[k]["all"]["trim"][10]["net"], r[k]["drop_net"])
        assert np.isclose(a[k]["first"]["trim"][0]["net"], r[k]["first"]["net"])
        assert not r[k]["watch"]


def test_candles_and_declared_trades():
    f = frame("pattern_case.csv")
    assert f.disclosed.sum() == 1500000 and f.disclosed.count() == 10
    assert p2(f.volume.values[-11:], f.candle.values[-10:])
    x = f[f.pattern]
    assert len(x) == 10 and x.disclosed.isna().sum() == 2
    assert x.loc[(x.candle > 0) & (x.change > 0), "disclosed"].tolist() == [
        120000.0,
        270000.0,
    ]
    assert x.loc[(x.candle < 0) & (x.change < 0), "disclosed"].sum() == 710000
