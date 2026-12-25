import json
from fractions import Fraction
from statistics import mean

import numpy as np
import pytest

from parse197 import clean, pairs, parse, sources
from sibling197 import (
    BOND,
    HERE,
    RULES,
    calendars,
    compare,
    order,
    prepare,
    read,
    screen,
)


def test_quantities():
    assert 1175694000 in pairs("原股东11756941175694000", 1000)
    assert 316746000 in pairs("网上社会公众投资者316746.00316746000.00", 1000)
    assert 158902000 in pairs("网上社会公众投资者15890215890.202943294.30", 1000)
    assert 12345600 in pairs(clean("数量（张）１２３,４５６张"), 100)


def test_reject_inconsistent_or_offline():
    x = "一、原股东优先配售500张50000元二、网上投资者400张40000元三、包销100张10000元"
    assert parse(x, 100000)["W"] == 40000
    assert parse(x, 100100)["status"] == "no_balance"
    assert parse("网下机构投资者获配10张" + x, 100000)["status"] == "offline"
    assert parse("网下机构投资者不适用不适用" + x, 100000)["status"] == "ok"


def test_sources():
    docs = sources()
    assert len({r["path"] for r in docs.values()}) == 936
    supply = read(HERE / "supply.json.gz")
    for k, r in supply.items():
        assert (
            r["stock"] == docs[k]["stock"] and r["issue"] < r["published"] < r["list"]
        )
        assert len(r["hash"]) == 64
        if r["status"] == "offline":
            continue
        assert r["status"] == "ok"
        assert r["P"] + r["W"] + r["U"] == r["face"]
        assert all(
            r[s] > 0 and r[s] % (1000 if k.startswith("11") else 100) == 0
            for s in "PWU"
        )
    assert (
        supply["113604"]["W"] == 110352000
        and supply["113604"]["published"] == "2020-11-13"
    )
    assert supply["128131"]["P"] == 1188083500
    assert supply["123117"]["U"] == 2373800
    assert not json.loads((HERE / "cross.json").read_text())["unresolved"]


def test_eligibility():
    groups, excluded, eligible, _ = prepare()
    assert len(eligible) == 841 and len(groups) == 146 and len(excluded) == 32
    assert sum(map(len, groups)) == 344
    assert sum(len(s["codes"]) for s in excluded) == 81
    assert {r["date"] for r in excluded}.isdisjoint({g[0]["date"] for g in groups})
    assert any(not r["filled"] for g in groups for r in g)
    assert any("113513" in r["reasons"] and "110045" in r["codes"] for r in excluded)


def test_exact_tie():
    b = {"face": 30, "P": 18, "W": 9, "U": 3, "code": "002"}
    a = {"face": 10, "P": 6, "W": 3, "U": 1, "code": "001"}
    for k in "PU":
        assert order([b, a], k) == [a, b]
    assert order([b, a], "R") == [b, a]


def test_earlier_reconstruction():
    old = {}
    for prefix in ["", "later_"]:
        old.update(read(BOND / (prefix + "execution.json.gz"))["orders"])
    _, _, dr, t = prepare()
    for k, r in dr.items():
        assert r["filled"] == (old[k]["qty"] > 0)
        assert r["net"] == pytest.approx(old[k]["net"], abs=1e-11)
        if r["filled"]:
            assert (
                t[k]["end"] == old[k]["sell_day"] and t[k]["entry"] == old[k]["buy_day"]
            )


def test_controls():
    groups, _, _, _ = prepare()
    for g in groups:
        for k in RULES:
            z = compare(g, k)
            ref = min(g, key=lambda v: (v["face"], v["code"]))
            other = [v for v in g if v["code"] != z["code"]]
            assert z["diff_size"] == pytest.approx(z["net"] - ref["gross"])
            assert z["diff_siblings"] == pytest.approx(
                z["net"] - mean(v["gross"] for v in other)
            )
            if not z["filled"]:
                assert z["net"] == z["double"] == 0
            if k == "P":
                top = max(Fraction(v["P"], v["face"]) for v in g)
                assert z["code"] in {
                    v["code"] for v in g if Fraction(v["P"], v["face"]) == top
                }


def test_balances():
    report = json.loads((HERE / "results.json").read_text())
    for k, book in read(HERE / "accounts.json.gz").items():
        z = report["rules"][k]
        assert not screen(z) and z["holm"] >= z["p"]
        assert not book["skipped"]
        assert (
            z["fills"]
            == len({r["entry"] for r in book["orders"]})
            == len(book["orders"])
        )
        assert all(r["cost"] <= 1e5 and r["qty"] % 10 == 0 for r in book["orders"])
        assert [v[0] for v in book["path"]] == calendars()["all"]
        cash, mv, equity = np.array([v[1:] for v in book["path"]]).T
        assert cash.min() >= 0 and mv[-1] == 0
        assert np.allclose(equity, cash + mv)
        assert sum(r["pnl"] - r["carry"] for r in book["orders"]) == pytest.approx(
            z["account"]["after_interest"]
        )
        assert equity[-1] == pytest.approx(1e6 + sum(r["pnl"] for r in book["orders"]))
