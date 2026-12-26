"""Frozen disclosures, corrected duplicates, arithmetic diagnostics and trading controls."""

import json

import numpy as np
import pandas as pd
import pytest

from actual240 import dated
from attribution240 import p2, read, subtract
from run240 import RULES, align, choose, safe, tags
from source240 import HERE, classify, f, normalize


def test_title_edges():
    def check(s):
        return classify("600036", "关于股东" + s + "的提示性公告")

    assert check("持股达到５％以上") == "candidate"
    assert check("持股比例达到15%") == "text"
    assert check("持股比例达到1.5%") == "text"
    assert check("持股比例变动达到5%") == "unsigned"
    assert check("减持到5%") == "exclude"
    assert check("持股比例被动增加至5%以上") == "mechanical"


def test_no_same_day_entry():
    raw = {
        "id": "123",
        "stock": "000001",
        "title": "关于股东持股达到5%的公告",
        "stamp": "2019-04-03T16:30:00+08:00",
        "path": "finalpage/2019-04-04/123.PDF",
    }
    a = normalize(raw)
    assert a["date"] == "2019-04-04"

    class Market:
        days = pd.bdate_range("2019-04-01", periods=100).difference(
            pd.to_datetime(["2019-04-05"])
        )
        codes = pd.Index(["000001"])
        last = len(days) - 1

    x = pd.DataFrame([a])
    x.date = pd.to_datetime(x.date)
    r = align(Market(), x).iloc[0]
    assert str(r.buy.date()) == "2019-04-08"


def test_each_rule_chooses_its_own_first():
    f = pd.DataFrame(
        {
            "code": ["000001"] * 3,
            "buy": ["2020-10-09"] * 3,
            "date": [1, 1, 2],
            "id": ["4", "1", "2"],
            "T": True,
            "B": [False, False, True],
        }
    )
    assert choose(f, "T").id.tolist() == ["1"]
    assert choose(f, "B").id.tolist() == ["2"]


def test_all_documents_joined():
    a, r = tags()
    docs = f.read(HERE / "documents.json.gz")
    assert a.id.is_unique and len(a) == len(docs) == 80 and r["ids"] == 6214
    assert set(a.id) == {
        i["id"] for i in docs if len(i["sha256"]) == 64 and i["chars"] > 100
    }
    assert a.loc[a.day_qty.notna(), "actual"].notna().all()
    assert not a.loc[a.kind.isin(["passive", "old"]), "B"].any()


def test_correction():
    a, _ = tags()
    assert len(dated(a, False)) == 27 and len(dated(a, True)) == 26
    z = dated(a, True)
    assert z[z.code == "300192"].actual.tolist() == [pd.Timestamp("2015-11-06")]
    assert z[z.code == "300192"].date.tolist() == [pd.Timestamp("2015-11-09")]
    assert z[~z.interval].day_qty.notna().all()


def test_volume_held_fixed_except_one_day():
    b = [
        [k, 10, 11 if k % 2 == 0 else 9, 130 if k % 2 == 0 else 100] for k in range(11)
    ]
    assert p2(b)
    assert not subtract(b, 30)["still_up"] and not subtract(b, 1)["still_p2"]
    assert b[-1][3] == 130
    with pytest.raises(AssertionError):
        subtract(b, 131)


def test_no_nan_register():
    assert safe({"unknown": np.float64(np.nan), "ok": np.bool_(True)}) == {
        "unknown": None,
        "ok": True,
    }


def test_known_daily_purchases():
    b = json.loads((HERE / "bars.json").read_text())
    assert len(b) == 16 and len({(a["code"], a["actual"]) for a in b}) == 16
    for a in b:
        assert a["bars"][-1][0] == a["actual"]
        assert a["part"] == pytest.approx(a["qty"] / a["bars"][-1][-1])
        assert a["p2"] == p2(a["bars"])
        assert subtract(a["bars"], a["qty"])["still_up"] == a["still_up"]


def test_frozen_results():
    a = read("selection")
    e = read("events")
    r = json.loads((HERE / "results.json").read_text())["tests"]
    orders = read("orders")
    for k in RULES:
        h = choose(e, k)
        assert set(h.id) == set(a.loc[a["pick_" + k], "id"])
        assert not h.duplicated(["buy", "code"]).any() and (h.buy > h.date).all()
        assert r[k]["net"] == pytest.approx(h.groupby("day").net.mean().mean())
        for i, name in enumerate(("account", "late_account")):
            z = orders[(orders.rule == k) & (orders.delay == i)]
            assert len(z) == r[k][name]["counts"]["buys"]
            assert z.pnl.sum() == pytest.approx(r[k][name]["net_profit"])
