"""Recompute classifications, execution paths, contrasts and cash without the stored summaries."""

from collections import Counter

import numpy as np
import pandas as pd
import pytest

from events212 import DS, HERE, IX, RULES, calendar, groups, market, read
from stats212 import failures, holm, infer
from verify212 import extract

# isort: split
from stats209 import infer as prior_infer


@pytest.fixture(scope="module")
def source():
    return market()[:3]


@pytest.fixture(scope="module")
def data():
    return (
        pd.read_csv(HERE / "events.csv", dtype={"code": str}),
        read(HERE / "results.json"),
        read(HERE / "accounts.json.gz"),
    )


def test_groups():
    assert list(groups("pre", 130, 130)) == ["preAll", "preHigh"]
    assert list(groups("post", 129, 130)) == ["postAll", "postDiscount", "postHigh"]
    assert list(groups("pre", 98, 99)) == ["preAll", "preDiscount"]
    assert list(groups("pre", 100, 100)) == ["preAll"]


def test_terms():
    x = read(HERE / "terms.json")["rows"]
    assert len(x) == 1072
    assert all(len(r) == 2 for r in x.values())
    assert extract("转股起止日期：2024 年 1 月 2 日至2030年1月1日，代码 113102") == (
        ["2024-01-02"],
        {"113102"},
    )


def test_calendar_and_groups(data, source):
    x, _, _ = data
    info, prices, em = source
    dates = calendar(info)
    for stage, h in [("pre", 5), ("post", 0)]:
        z = x[x.rule == stage + "All"]
        assert len(z) == z.code.nunique() == 907
        assert set(z[z.premium < -1e-9].code) == set(
            x[x.rule == stage + "Discount"].code
        )
        assert set(z[z.parity >= 130].code) == set(x[x.rule == stage + "High"].code)
        for t in z.itertuples():
            assert dates[t.code] == t.D
            assert IX[t.D] - IX[t.entry] == h and IX[t.entry] - IX[t.signal] == 1
            assert t.price == prices[t.code][t.signal][1]
            p, v = em[t.code][t.signal]
            assert t.premium == pytest.approx(p / v - 1)
            assert t.parity == pytest.approx(v)


def test_matches(source):
    info, q, em = source
    cal = calendar(info)
    x = pd.read_csv(HERE / "selection.csv", dtype={"code": str})
    assert len(x) == 1824
    for t in x[x.reason == "ok"].itertuples():
        for col in [t.A, t.B]:
            assert len(set(col.split())) == 5 and t.code not in col.split()
            for k in col.split():
                assert cal[k] < DS[IX[t.D] - 10] or cal[k] > DS[IX[t.D] + 10]
                assert info[k]["listed"] <= DS[IX[t.entry] - 21]
                assert t.signal in q[k] and t.signal in em[k]
        assert all(k[:2] == t.code[:2] for k in t.B.split())


def test_ranks_independent(source):
    info, q, em = source
    cal = calendar(info)
    x = pd.read_csv(HERE / "selection.csv", dtype={"code": str})
    for t in x[x.reason == "ok"].iloc[::61].itertuples():
        s = t.signal
        prior = DS[IX[t.entry] - 21]
        pts = {}
        for k, d in info.items():
            if k not in cal or (
                k != t.code and DS[IX[t.D] - 10] <= cal[k] <= DS[IX[t.D] + 10]
            ):
                continue
            if (
                d["listed"] > prior
                or (d["notice"] and d["notice"] <= s)
                or not d["size"]
                or d["size"] < 0
            ):
                continue
            if s not in em.get(k, {}) or prior not in q.get(k, {}) or s not in q[k]:
                continue
            p = q[k][s][1]
            if abs(p / em[k][s][0] - 1) > 0.005:
                continue
            pts[k] = [p, em[k][s][1], d["size"], p / q[k][prior][1] - 1]
        peers = [k for k in pts if k != t.code]
        assert (
            sorted(peers, key=lambda k: (abs(pts[k][1] - pts[t.code][1]), k))[:5]
            == t.A.split()
        )
        a = {k: v for k, v in pts.items() if k[:2] == t.code[:2]}
        ranks = []
        for col in zip(*a.values(), strict=True):
            counts = Counter(col)
            weights = {}
            n = 0
            for v, num in sorted(counts.items()):
                weights[v] = n * 2 + num + 1
                n += num
            ranks.append(weights)

        def distance(k, a=a, ranks=ranks, t=t):
            return sum(
                (rank[a[t.code][i]] - rank[a[k][i]]) ** 2
                for i, rank in enumerate(ranks)
            )

        assert (
            sorted([k for k in a if k != t.code], key=lambda k: (distance(k), k))[:5]
            == t.B.split()
        )


def test_full_tape(source):
    _, q, _ = source
    orders = read(HERE / "orders.json.gz")
    for batch in orders:
        for mode in ["primary", "opening", "late"]:
            for k, t in batch[mode].items():
                if t["status"] != "exit":
                    continue
                i, j = IX[t["entry"]], IX[t["end"]]
                col = int(mode != "opening")
                assert t["buy"] == q[k][DS[i]][col] <= t["cap"]
                assert t["sell"] == q[k][DS[j]][col]
                assert 5 <= j - i <= 15 and len(t["marks"]) == j - i
                assert t["net"] == pytest.approx(
                    t["sell"] * 0.9985 / (t["buy"] * 1.0015) - 1
                )
                assert t["marks"][0] == q[k][DS[i]][1]


def test_cash(data, source):
    _, results, accounts = data
    _, q, _ = source
    for rule, books in accounts.items():
        for mode, b in books.items():
            d = b["daily"]
            ix = {v[0]: j for j, v in enumerate(d)}
            flows = np.zeros(len(d))
            marks = flows.copy()
            col = int(mode != "opening")
            fee = 0.003 if mode == "double" else 0.0015
            for r in b["orders"]:
                k, i, j, n = r["code"], ix[r["entry"]], ix[r["end"]], r["qty"]
                cost = n * q[k][r["entry"]][col] * (1 + fee)
                sale = n * q[k][r["end"]][col] * (1 - fee)
                assert n % 10 == 0 and cost <= 1e5
                assert sale - cost == pytest.approx(r["pnl"])
                flows[i] -= cost
                flows[j] += sale
                for h in range(i, j):
                    if d[h][0] in q[k]:
                        last = q[k][d[h][0]][1]
                    marks[h] += last * n
            cash = 1e6 + flows.cumsum()
            assert cash.min() >= 0
            np.testing.assert_allclose(
                cash + marks, [v[3] for v in d], atol=1e-5, rtol=0
            )
            assert results[rule]["accounts"][mode]["profit"] == pytest.approx(
                cash[-1] - 1e6
            )


def test_uncertainty(data):
    t, results, _ = data
    for rule in RULES:
        x = t[t.rule == rule]
        for g in "AB":
            diff = (x.net - x[g + "_gross"]).groupby(x.entry).mean()
            a = prior_infer(diff)
            b = results[rule][g]
            assert a["p"] == b["p"]
            assert a["t"] == pytest.approx(b["t"])
            assert diff.mean() == pytest.approx(b["diff"])
            np.testing.assert_allclose(a["ci"], b["ci"])
        assert failures(results[rule]) == results[rule]["fail"]
    assert infer(pd.Series([0.0] * 5))["p"] == 1


def test_holm():
    vals = {k: {"p": v} for k, v in enumerate([0.11, 0.01, 0.12, 0.90])}
    holm(vals)
    assert [v["holm"] for v in vals.values()] == pytest.approx([0.33, 0.04, 0.33, 0.90])


def test_mechanism(data):
    t, _, _ = data
    x = t[t.status == "exit"]
    np.testing.assert_allclose(x.gross, x.conversion + x.residual, atol=1e-10)
    v = read(HERE / "audit.json")
    for stage in ["pre", "post"]:
        y = x[
            (x.rule == stage + "Discount")
            & (x.prem_buy < -1e-9)
            & (x.prem_exit > x.prem_buy + 1e-9)
        ]
        assert len(y) == v["discounts"][stage]["held_shrunk"]
        assert int((y.net < 0).sum()) == v["discounts"][stage]["held_lose"]


def test_dates(data):
    x, _, _ = data
    d = pd.read_csv(HERE / "dates.csv", dtype={"code": str})
    c = d[d.source == "conversion"].set_index("code")
    assert len(c) == 912 and c.code_in_text.all() and c.index.is_unique
    for k, r in c.iterrows():
        assert r.D in DS
        if r.flag == "exact":
            assert r.D in r.dates.split()
        else:
            assert r.flag == "next"
            assert any(DS[IX[r.D] - 1] < day < r.D for day in r.dates.split())
    a = d[d.source == "listing"]
    assert set(a.code) == set(x[x.rule == "preDiscount"].code)
    assert a.early.all() and a.code_in_text.all()
    assert list(a[a.flag == "no_date"].code) == ["110038"]
    assert len(a[a.flag.isin(["exact", "next"])]) == 74


def test_shift_accounting(data):
    x, _, _ = data
    audit = read(HERE / "audit.json")
    for rule in RULES:
        a = x[x.rule == rule]
        move = (a.net - a.opening).groupby(a.entry).mean().mean()
        assert sum(
            r["impact"] for r in audit[rule]["timing"].values()
        ) == pytest.approx(move)
        assert sum(r["n"] for r in audit[rule]["timing"].values()) == len(a)
