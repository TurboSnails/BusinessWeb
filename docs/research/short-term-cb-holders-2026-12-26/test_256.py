"""Reconcile the frozen inputs without relying on the aggregation routine."""

import re
from collections import Counter
from decimal import Decimal
from statistics import mean

import pytest

from audit256 import bound, change, exposure, rows
from fetch256 import CACHE, PAR, SRC, days, m, read
from parse256 import data, findtable, parse, raw, squash
from tables256 import sources

H = rows("holdings.csv")
P = rows("paired.csv")


def test_scope():
    original = read(SRC / "orders.json.gz")["M1P"]
    expected = [
        (d, k, x[0])
        for d, g in original.items()
        if d[5:7] in ("01", "07")
        for k, x in g["matches"].items()
    ]
    assert [(r["day"], r["code"], r["peer"]) for r in P] == expected
    assert len(expected) == 60
    assert Counter(r["kind"] for r in H) == {"new": 60, "old": 51, "issue": 60}
    assert len({r["id"] for r in H}) == 171
    for r in H:
        assert re.fullmatch("[0-9a-f]{64}", r["sha256"])
        assert r["path"] == f"finalpage/{r['published']}/{r['id']}.PDF"
        if r["kind"] == "issue":
            assert r["published"] < r["listed"]
        else:
            assert r["published"] > r["day"] > r["when"] >= r["listed"]


def test_limits():
    first = {"threshold": "20", "fund": ""}
    last = {"threshold": "12", "fund": "20"}
    assert change(first, last) == (0, 20)
    assert change(last, first) == (-20, 0)
    assert bound({"threshold": "", "fund": ""}) == (None, None)
    assert change(first, {"threshold": "", "fund": ""}) == (None, None)
    f = {"day": "D1", "-1": {"date": "D-1", "shares": 2}, "unit": 1}
    row = dict(**first, code="X")
    for p, state in [
        ({}, "missing"),
        ({"Y": [2]}, "absent"),
        ({"X": [0]}, "zero"),
        ({"X": [1]}, "below_or_equal"),
        ({"X": [2]}, "above"),
    ]:
        assert exposure(row, "D", f, {"D1": {"basket": p}})["state"] == state


def test_basket():
    f = read(PAR / "fund.json")
    b = read(SRC / "extra.json.gz")
    ref = {(r["roll"], r["code"]): r for r in rows(PAR / "basket.csv")}
    for r in H:
        if r["kind"] == "issue":
            continue
        day = f[r["day"]]
        qty = b[day["day"]]["basket"].get(r["code"], [None])[0]
        if qty is None:
            assert r["state"] == "absent" and not r["estimate"]
        else:
            n = Decimal(day["-1"]["shares"]) * qty * 10 / day["unit"]
            assert Decimal(r["estimate"]) == n
            assert (r["state"] == "above") == bool(
                r["threshold"] and n > int(r["threshold"])
            )
    for r in P:
        assert float(r["excess"]) == pytest.approx(
            float(ref[r["day"], r["code"]]["excess"]), abs=1e-12
        )


def test_bounds():
    assert Counter(r["reason"] for r in H) == {
        "ok": 162,
        "review": 6,
        "partial": 1,
        "missing": 2,
    }
    assert sum(bool(r["min_change"]) for r in P) == 57
    assert sum(bool(r["max_change"]) for r in P) == 57
    for r in P:
        if r["min_change"]:
            assert int(r["min_change"]) == int(r["new_fund"] or 0) - int(
                r["issue_threshold"]
            )
            assert int(r["max_change"]) == int(r["new_fund"] or r["new_threshold"])
    assert {
        r["code"]: int(r["min_change"]) for r in P if int(r["min_change"] or 0) > 0
    } == {
        "118051": 260740,
        "127107": 726177,
        "123261": 134745,
        "118061": 334310,
        "118060": 635560,
        "123271": 441436,
        "123270": 361609,
    }
    assert sum(int(r["new_fund"]) for r in P if r["new_fund"]) == 3152926


def test_weights():
    p = [r for r in P if r["new_threshold"] and r["old_threshold"]]
    assert Counter((bool(r["new_fund"]), bool(r["old_fund"])) for r in p) == {
        (False, False): 51,
        (True, True): 7,
        (False, True): 1,
    }
    d = {r["when"] for r in p}
    assert len(d) == 11
    for name, num in [("new", 3), ("old", 4)]:
        rates = [
            mean(int(bool(r[name + "_fund"])) for r in p if r["when"] == day)
            for day in d
        ]
        assert mean(rates) == num / 11
        assert set(rates) == {0, 1}
    assert all(not r["hit"] or not r["unseen"] for r in rows("monthly.csv"))


def test_manual():
    balances = {
        "1209488727": 371107,
        "1210227419": 251000 // 100,
        "1211922528": 7280,
        "1211763495": 409 * 10,
        "1215294337": 130240,
        "1222038391": 59690,
    }
    assert {
        r["id"]: int(r["threshold"]) for r in H if r["reason"] == "review"
    } == balances
    assert {r["code"] for r in H if not r["threshold"]} == {
        "128138",
        "123130",
        "127060",
    }
    assert {
        r["code"]: int(r["threshold"])
        for r in H
        if r["id"] in ("1210293319", "1216455168")
    } == {"127021": 66874, "113660": 77070}


@pytest.mark.skipif(
    not (CACHE / "1210293319.pages").exists(), reason="requires local PDF extracts"
)
def test_pdf_amounts():
    issue = {
        r["SECURITY_CODE"]: round(r["ACTUAL_ISSUE_SCALE"] * 1e6)
        for r in read(m.SNAP)["cb_list"]
        if r["ACTUAL_ISSUE_SCALE"]
    }
    for r, a in zip(sources(), H, strict=True):
        doc = raw(r["id"])
        assert doc["sha256"] == a["sha256"]
        text = squash("".join(doc["pages"].values()))
        assert bool(
            re.search("博时中证可转|可交换债券交易型|可转债及可|可转债ETF", text)
        ) == bool(a["fund"])
        if a["reason"] != "ok":
            continue
        result = parse(r)
        assert result["reason"] == "ok"
        for field in ["threshold", "fund", "rank", "page", "unit"]:
            assert str(result[field]) == a[field]
        t = findtable(doc)[-1][2].replace("10.658,554", "10,658,554")
        if r["code"] == "127021":
            t = t[t.index("特发转2") :]
        _, numbers, _ = data(t)
        assert len(numbers) == 10
        for _, qty, pct in numbers:
            units = qty * {"张": 1, "元": 0.01, "手": 10}[a["unit"]]
            assert units <= issue[r["code"]]
            if r["kind"] != "old":
                assert abs(units / issue[r["code"]] * 100 - pct) <= 0.00501


def test_pre_entry():
    ds = days()
    listed = {r["code"]: r["listed"] for r in H if r["kind"] == "new"}
    assert sorted(
        ds.index(r["entry"]) - ds.index(listed[r["code"]]) for r in P if r["new_fund"]
    ) == [3, 4, 4, 7, 9, 11, 13]
