"""Independent checks from archived filings, secondary quote feed and cash flows."""

import json
from collections import Counter, defaultdict
from datetime import date
from decimal import Decimal as D

import numpy as np
import pytest

from fetch261 import DS, HERE, IX, load, read, roster

TE = load("terms.csv")
TR = load("trades.csv")
ST = json.loads((HERE / "results.json").read_text())
V = read(HERE / "tencent.json.gz")
BARS = {(k, q[0]): q for k, x in V.items() for q in x["days"]}


def test_sources():
    assert len(roster()) == 117 and len(TE) == 234
    assert len(load("notices.csv")) == len(load("fields.csv")) == 656
    assert all(x["sha256"] for x in load("notices.csv"))
    assert len(load("check.csv")) == 448
    assert all(
        x["match"] == "True" and abs(float(x["ratio"]) - 10) < 0.001
        for x in load("check.csv")
    )
    q = read(HERE / "quotes.json.gz")
    # Tencent quotes in whole lots vs individual bonds from Sina.
    assert (
        max(
            abs(q[k][d][2] - float(y[5]) * 10)
            for (k, d), y in BARS.items()
            if d in q[k]
        )
        <= 5
    )
    assert len(load("audit.csv")) == 207
    assert all(x["flags"] == "11111" for x in load("audit.csv"))


def test_as_of():
    idx = {r["id"]: r for r in load("notices.csv")}
    terms = {r["id"]: r for r in load("fields.csv")}
    assert Counter(x["status"] for x in TE) == {
        "ok": 201,
        "no_active_market": 10,
        "no_prior_date": 17,
        "public_risk": 6,
    }
    for r in TE:
        if r["status"] not in ("ok", "public_risk"):
            continue
        for key in ("price_id", "time_id", "risk"):
            if not r[key]:
                continue
            z = idx[r[key]]
            assert (
                z["code"] == r["code"]
                and max(z["stamp"][:10], z["path"].split("/")[1]) < r["entry"]
            )
        assert IX[r["last"]] - IX[r["entry"]] == int(r["lead"])
        assert terms[r["price_id"]]["gross"] == r["gross"]
        assert terms[r["time_id"]]["last"] == r["last"]
    assert {r["last"] for r in TE if r["code"] == "127015"} == {"2025-12-26"}
    assert {r["personal"] for r in TE if r["code"] == "128121"} == {"107.6"}


def test_settlement():
    pay = {x["code"]: x for x in load("payments.csv")}
    assert len(pay) == 110
    assert {x["code"] for x in TE if x["result"]} == set(pay)
    for t in TE:
        if t["status"] != "ok":
            continue
        p = pay[t["code"]]
        assert t["result"] == p["id"]
        if t["code"] == "113579":
            assert p["path"].endswith("#page=140")
        else:
            gap = abs(float(p["cash"]) / int(p["qty"]) - float(t["gross"]))
            assert gap < (0.004 if t["code"] == "127015" else 1e-7)


@pytest.mark.parametrize("rule", list("ABCD"))
def test_orders(rule):
    lookup = {
        r["code"]: r
        for r in TE
        if r["status"] == "ok" and int(r["lead"]) == (0 if rule in "AB" else 5)
    }
    for mode in ("base", "double", "close"):
        rows = [r for r in TR if r["rule"] == rule and r["mode"] == mode]
        assert len(rows) == len(lookup)
        fee = D("0.003") if mode == "double" else D("0.0015")
        gains = []
        for x in rows:
            k = x["code"]
            r = lookup[k]
            d = r["entry"]
            prev = D(BARS[k, DS[IX[d] - 1]][2])
            p = D(BARS[k, d][2 if mode == "close" else 1])
            g = D(r["gross"])
            n = 20 + g * D(".8")
            cap = (
                (n if rule == "B" else g)
                / D("1.0015")
                / (1 + D(".02") * (15 if rule in "AB" else 22) / 365)
            )
            cap = min(cap, prev * D("1.05")).quantize(D(".001"), rounding="ROUND_DOWN")
            assert D(x["limit"]) == cap
            if p > cap:
                assert x["qty"] == "0" and x["reason"] == "limit"
                continue
            qty = 10 * int(D(10000) / (cap * D("1.0015")))
            assert qty == int(x["qty"]) and x["account"] == "True"
            t = r["last"]
            days = (date.fromisoformat(t) - date.fromisoformat(d)).days
            if rule == "C":
                result = D(BARS[k, t][1]) * (1 - fee)
            else:
                assert r["personal"] and r["result"]
                result = D(r["personal"])
                days += 15
            cost = qty * p * (1 + fee)
            pnl = qty * result - cost
            gains.append(float(pnl - cost * D(".02") * days / 365))
            assert float(x["profit"]) == pytest.approx(float(pnl), abs=1e-7)
        s = ST[rule][mode]
        assert s["after"] == pytest.approx(sum(gains), abs=1e-7)
        assert s["fills"] == len(gains)
        book = [
            x for x in load("ledger.csv") if x["mode"] == mode and x["rule"] == rule
        ]
        assert float(book[-1]["cash"]) == pytest.approx(1e6 + s["profit"], abs=1e-6)
        assert all(float(x["cash"]) >= 0 for x in book)


def test_inference():
    for k, s in ST.items():
        base = s["base"]
        rows = [r for r in TR if r["mode"] == "base" and r["rule"] == k]
        daily = defaultdict(list)
        for r in rows:
            daily[r["entry"]].append(float(r["excess"]))
        x = np.array([np.mean(g) for g in daily.values()])
        m = np.array([(int(d[:4]) - 2023) * 12 + int(d[5:7]) - 1 for d in daily])
        assert base["excess"] == pytest.approx(x.mean())
        assert not base["watch"] and base["holm"] == 1
        if not np.any(x):
            assert base["t"] is None and base["p"] == 1
            continue
        K = np.maximum(0, 1 - abs(m[:, None] - m) / 3)
        z = x - x.mean()
        assert base["t"] == pytest.approx(x.sum() / np.sqrt(z @ K @ z))
        rng = np.random.default_rng(261)
        starts = rng.integers(46, size=(19999, 16))
        blocks = (
            np.concatenate(
                [starts[:, :, None] + offset for offset in [0, 1, 2]], axis=2
            ).reshape(19999, -1)[:, :46]
            % 46
        )
        totals = np.bincount(m, weights=x, minlength=46)[blocks].sum(axis=1)
        counts = np.bincount(m, minlength=46)[blocks].sum(axis=1)
        assert min(counts) > 0
        assert (
            base["p"] == (1 + (totals / counts >= 2 * x.mean() - 1e-14).sum()) / 20000
        )


def test_warning_outcomes():
    w = load("warnings.csv")
    assert len(w) == 12 and not {x["code"] for x in TR} & {x["code"] for x in w}
    assert {x["name"] for x in w if x["reason"] == "paid"} == {"龙大转债"}
    assert {x["name"] for x in w if x["reason"] == "unknown"} == {
        "东时转债",
        "岭南转债",
    }
    assert all(x["reason"] == "sold" for x in w if x["rule"] == "C" and int(x["qty"]))


def test_frontier():
    rows = [r for r in load("frontier.csv") if r["explicit"] == "True"]
    assert len(rows) == 97
    assert sum(float(x["op"]) < float(x["gross"]) for x in rows) == 70
    assert [x["name"] for x in rows if float(x["op"]) < float(x["net"])] == ["蓝帆转债"]
    assert all(float(x["break_even_bp"]) < 0 for x in rows)
