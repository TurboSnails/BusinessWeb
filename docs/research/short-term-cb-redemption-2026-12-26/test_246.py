import gzip
import json
from types import SimpleNamespace

import numpy as np
import pandas as pd
import pytest

from extract246 import extract
from roster246 import deadline, roster
from run246 import HERE, group, nearest

CAL = pd.bdate_range("2020-01-01", "2020-03-31")


def mock(**kwargs):
    return dict(
        {
            "id": "1",
            "date": "2020-01-03",
            "stock": "001234",
            "title": "转债赎回",
            "reg": "2020-01-10",
            "last": "",
            "prior": "",
            "stop": "",
            "result": False,
            "count": "",
        },
        **kwargs,
    )


def test_date_priority():
    for text in ("最后转股日为2020年1月9日", "转股截止日：2020年01月09日"):
        z = extract(text + "赎回登记日：2020年1月10日")
        assert z["last"] == ["2020-01-09"] and z["reg"] == ["2020-01-10"]
    assert deadline(SimpleNamespace(**mock(last="2020-01-09")), CAL)[0] == "2020-01-09"
    assert (
        deadline(SimpleNamespace(**mock(reg="", stop="2020-01-13")), CAL)[0]
        == "2020-01-10"
    )


@pytest.mark.parametrize(
    ("s", "n"),
    [
        ("赎回数量为10,300张", 10300),
        ("赎回数量为123.00张", 123),
        ("赎回数量：人民币1,076,000元（10,760）张", 10760),
        ("赎回数量：6,960,000元", 69600),
    ],
)
def test_count(s, n):
    assert extract(s)["count"] == [n]


def test_calendar():
    a = roster(
        pd.DataFrame(
            [
                mock(),
                mock(id="2", date="2020-01-05"),
                mock(id="3", result=True, date="2020-01-11"),
            ]
        ),
        CAL,
    )
    assert a.tag.tolist() == ["use", "duplicate", "use"]
    assert a.entry.tolist() == ["2020-01-14", "2020-01-14", "2020-01-13"]
    assert roster(pd.DataFrame([mock(date="2020-01-11")]), CAL).tag.iloc[0] == "expired"


def test_distance():
    a = np.array([[4, 5], [2, 3], [6, 7], [6, 6], [1, 1], [6, 3], [8, 9]])
    assert nearest(a, 0, np.arange(6, 0, -1)).tolist() == [3, 1, 2, 5, 4]


@pytest.mark.skipif(not (HERE / "results.json").exists(), reason="requires run246")
def test_ledger():
    stats = json.loads((HERE / "results.json").read_text())
    books = json.loads(gzip.decompress((HERE / "books.json.gz").read_bytes()))
    x = pd.read_csv(HERE / "events.csv.gz", dtype={"code": str, "id": str})
    refs = pd.read_csv(HERE / "peers.csv.gz", dtype={"code": str, "id": str})
    z = pd.read_csv(HERE / "coverage.csv.gz", dtype={"code": str, "id": str})
    assert (z.entry > z.date).all()
    assert x.id.is_unique and len(x) == z.eligible.sum()
    assert (x.V <= x.W).all()
    idx = x.set_index("id")
    for (i, k), t in refs.groupby(["id", "ref"]):
        r = idx.loc[i]
        assert not set(t.code) & set(x.loc[x.day == r.day, "code"])
        assert t.code.is_unique and len(t) <= 5
        assert t.gross.mean() == pytest.approx(r[k + "gross"])
        assert t.distance.is_monotonic_increasing
    for key, book in books.items():
        a = group(x, key)
        assert len(a) == len(book["trades"]) + len(book["skips"])
        p = pd.DataFrame(
            book["path"], columns=["date", "cash", "held", "nav"]
        ).set_index("date")
        flow = pd.Series(0.0, index=p.index)
        for buy, sell, code, n, cost, credit, delay in book["trades"]:
            assert len(a[(a.code == code) & (a.entry == buy)]) == 1
            assert p.index.get_loc(sell) - p.index.get_loc(buy) == 5 + delay
            assert n > 0 and n % 100 == 0
            flow[buy] -= cost
            flow[sell] += credit
        np.testing.assert_allclose(1e6 + flow.cumsum(), p.cash, atol=1e-6, rtol=0)
        np.testing.assert_allclose(p.cash + p.held, p.nav)
        assert p.nav.iloc[-1] == pytest.approx(book["summary"]["nav"])
        assert (p.nav / p.nav.cummax() - 1).min() == pytest.approx(
            book["summary"]["dd"]
        )
        g = a[a.matched].groupby("day").mean(numeric_only=True)
        q = stats["tests"][key]
        for k in "XY":
            assert (g.net - g[k + "gross"]).mean() == pytest.approx(q[k]["mean"])


def test_published():
    from report246 import render

    assert render() == (HERE / "RESULTS.md").read_text()
    a = json.loads((HERE / "audit.json").read_text())
    x = json.loads((HERE / "results.json").read_text())
    assert a["pnl5"] + a["others"] == pytest.approx(x["accounts"]["V"]["nav"] - 1e6)
    assert a["paired"] == a["same"] + a["partial"] + a["separate"]
