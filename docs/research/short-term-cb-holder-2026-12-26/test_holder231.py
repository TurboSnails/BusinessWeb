"""Check calendar, exclusions, averaging, cash arithmetic and robustness diagnostics."""

from collections import defaultdict
from datetime import date, timedelta
from statistics import mean

import numpy as np
import pandas as pd
import pytest

from run231 import finish, group, infer
from select231 import DS, HERE, IX, RULES, bucket, keep, m, pair, sample
from source231 import KEYS

events = pd.read_csv(
    HERE / "events.csv", dtype={"code": str, "id": str}, float_precision="round_trip"
)
selection = pd.read_csv(
    HERE / "selection.csv", dtype={"code": str, "id": str}, float_precision="round_trip"
)
orders = m.read(HERE / "orders.json.gz")
accounts = m.read(HERE / "accounts.json.gz")
results = m.read(HERE / "results.json")


def test_search_coverage():
    pages = m.read(HERE / "titles.json.gz")
    for key in KEYS:
        day = date(2018, 1, 1)
        ids = []
        for p in pages:
            if p["key"] != key or p["mode"] != "base" or p["total"] > 30:
                continue
            assert day.isoformat() == p["start"] and len(p["rows"]) <= 30
            ids.extend(r["id"] for r in p["rows"])
            day = date.fromisoformat(p["end"]) + timedelta(days=1)
        assert day == date(2026, 11, 1)
        assert len(ids) == len(set(ids))


def test_union_across_search_ranges():
    pages = m.read(HERE / "titles.json.gz")
    all_ids = {r["id"] for p in pages for r in p["rows"]}
    leaves = {
        r["id"]
        for p in pages
        if p["mode"] == "base" and p["total"] <= 30
        for r in p["rows"]
    }
    assert all_ids == set(selection.id)
    assert len(all_ids - leaves) >= 26
    assert all(p["page"] == 1 or p["mode"] == "extra" for p in pages)


def test_titles():
    assert keep("关于控股股东减持公司可转债的公告")
    for s in [
        "股东股份减持触及转债公告",
        "主承销商减持可转债公告",
        "股东减持转债计划减持公告",
        "股东减持可转换公司债券的更正公告",
    ]:
        assert not keep(s)
    assert selection[selection.status == "ok"].id.is_unique
    assert not set(selection.query("status=='ok'").id) & {
        "1207307659",
        "1210312662",
        "1207462088",
    }
    assert "1207462089" in set(selection.query("status=='ok'").id)


def test_sample():
    pdf = m.read(HERE / "pdf.json")
    assert len(pdf) == 50 and [r["id"] for r in pdf] == [
        r["id"] for r in sample(selection)
    ]
    assert all((t["name_found"] or t["code_found"]) and t["mentions"] for t in pdf)


def test_eligibility_and_timing():
    last = {}
    excluded = defaultdict(set)
    for r in selection.dropna(subset=["code"]).itertuples():
        excluded[r.entry].add(r.code)
    for r in selection[selection.status == "ok"].itertuples():
        assert (
            r.prev == DS[IX[r.entry] - 1]
            and r.entry > max(r.stamp[:10], r.path.split("/")[1]) >= r.prev
        )
        assert IX[r.entry] - last.get(r.code, -100) > 10
        last[r.code] = IX[r.entry]
        assert r.listed <= r.prev
        for g in (r.A, r.B):
            assert len(set(g.split())) == 5 and not set(g.split()) & excluded[r.entry]
        assert all(k[:2] == r.code[:2] for k in r.B.split())
        assert bool(r.weak) == (r.prior < 0 and r.prior < r.B_prior)


def test_matching():
    assert [bucket(DS[500 - j], 500) for j in (1, 20, 21, 125, 126)] == [0, 0, 1, 1, 2]
    pool = {
        str(110000 + i): {
            "parity": 100,
            "price": 110,
            "size": 2,
            "age": -20230301,
            "bucket": 1,
            "prior": 0.01,
        }
        for i in range(7)
    }
    a, b = pair("110006", pool)
    assert a == b == sorted(pool)[:5]
    pool["110001"]["prior"] = None
    a, b = pair("110006", pool)
    assert "110001" in a and "110001" not in b


@pytest.mark.parametrize("rule", RULES)
def test_financials(rule):
    r = results[rule]
    daily = defaultdict(list)
    for rec in orders:
        if rec["rule"] != rule:
            continue
        x = rec["primary"]
        t = x[rec["code"]]
        v = 0.0
        if "buy" in t:
            assert t["buy"] <= t["cap"]
            assert IX[t["end"]] - IX[t["entry"]] == int(rule[1]) + t["delay"]
            v = t["sell"] * 9985 / (t["buy"] * 10015) - 1
        assert v == pytest.approx(t["net"], abs=1e-12)
        daily[t["entry"]].append(
            [v, *[v - mean(x[k]["gross"] for k in rec[g]) for g in "AB"]]
        )
    check = np.mean([np.mean(v, axis=0) for v in daily.values()], axis=0)
    assert check == pytest.approx([r["net"], r["A"]["diff"], r["B"]["diff"]], abs=1e-12)
    assert len(daily) == r["days"]
    values = events[events.rule == rule].groupby("entry").net.mean()
    diff = values - events[events.rule == rule].groupby("entry").B_gross.mean()
    score = (diff - diff.mean()).reindex(DS).fillna(0).to_numpy()
    var = score @ score + 2 * sum(
        (1 - j / 21) * (score[:-j] @ score[j:]) for j in range(1, 21)
    )
    assert r["B"]["t"] == pytest.approx(diff.sum() / np.sqrt(var), abs=1e-10)
    assert infer(diff)["p"] == r["B"]["p"]


@pytest.mark.parametrize("rule", RULES)
def test_account(rule):
    records = {r["id"]: r for r in orders if r["rule"] == rule}
    for key, b in accounts[rule].items():
        fee = 0.003 if key == "double" else 0.0015
        cash = defaultdict(float)
        marks = defaultdict(float)
        busy = {}
        for r in b["orders"]:
            t = records[r["id"]]["late" if key == "late" else "primary"][r["code"]]
            assert r["qty"] % 10 == 0 and r["qty"] * t["cap"] * (1 + fee) <= 1e5
            assert r["entry"] > busy.get(r["code"], "")
            busy[r["code"]] = r["end"]
            cash[r["entry"]] -= t["buy"] * r["qty"] * (1 + fee)
            cash[r["end"]] += t["sell"] * r["qty"] * (1 - fee)
            for j, p in enumerate(t["marks"], IX[r["entry"]]):
                marks[DS[j]] += p * r["qty"]
        balance = 1e6
        for day, c, v, nav in b["daily"]:
            balance += cash[day]
            assert (
                abs(balance - c) < 1e-6
                and balance >= 0
                and abs(marks[day] - v) < 1e-6
                and abs(balance + v - nav) < 1e-6
            )


def test_diagnostic():
    r = m.read(HERE / "review.json")
    w = events[(events.rule == "W5") & events.entry.ge("2022-08-01")]
    for count, stats in r["trim"].items():
        top = w.groupby("entry").net.mean().nlargest(int(count))
        assert stats == pytest.approx(group(w[~w.entry.isin(top.index)]), abs=1e-12)


def test_stepdown():
    x = {
        k: dict(results[k], p=p)
        for k, p in zip(RULES, [0.3, 0.01, 0.011, 0.92], strict=True)
    }
    finish(x)
    assert [t["holm"] for t in x.values()] == pytest.approx([0.6, 0.04, 0.04, 0.92])
