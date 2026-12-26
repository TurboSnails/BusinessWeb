"""Replication with calendar grouping, per-session return products and year counts."""

import gzip
import itertools
import json
import math
from collections import Counter
from datetime import date
from statistics import mean

import numpy as np
import pytest

from compare258 import HERE, OLD, load, read
from quotes258 import reconcile, vote

M, CN, S = load()
D = [x["day"] for x in M]
ORIGINAL = read(HERE / "original.csv")
RAW = read(HERE / "early.csv")
REVISED = read(HERE / "reconciled.csv")
RES = json.loads((HERE / "source_check.json").read_text())


def test_closures():
    data = json.loads(gzip.decompress((HERE / "market.json.gz").read_bytes()))
    assert set(data["sz399001"]) == set(data["sh000001"]) == CN
    assert len(CN) == 6519
    observed = {
        d for d, x in data["hk02800"].items() if x[-1] > 0 and d <= "2014-11-14"
    }
    assert set(D) - observed == {"2005-12-13", "2009-04-06"} and not observed - set(D)
    assert len(D) == 3670 and len(set(D)) == len(D)
    segments = [
        list(g) for on, g in itertools.groupby(D, key=lambda d: d not in CN) if on
    ]
    assert segments[0] == [D[0]] == ["2000-01-03"]
    assert len(segments) == 66
    for n, g in enumerate(segments[1:]):
        a, c = RAW[2 * n : 2 * n + 2]
        assert a["buy"] == g[0] and a["sell"] == g[-1]
        assert c["buy"] == c["sell"] == D[D.index(g[-1]) + 1] and c["buy"] in CN
        assert len(g) == int(a["days"]) == int(c["days"])


def test_dividends():
    div = {x["day"]: float(x["amount"]) for x in read(HERE / "dividends.csv")}
    assert len(div) == 54 and len([d for d in div if d <= "2014-11-14"]) == 30
    assert {d: v for d, v in div.items() if d >= "2017"} == {
        r["day"]: float(r["div"]) for r in read(OLD / "daily.csv") if float(r["div"])
    }
    assert [m["div"] for m in M] == [div.get(d, 0.0) for d in D]


def direct(m, i, j):
    return (
        m[i]["close"]
        / m[i]["open"]
        * math.prod(
            (m[t]["close"] + m[t]["div"]) / m[t - 1]["close"]
            for t in range(i + 1, j + 1)
        )
        - 1
    )


@pytest.mark.parametrize("revised", [False, True])
def test_events(revised):
    m = [x.copy() for x in M]
    if revised:
        for row in read(HERE / "sources_diff.csv"):
            m[D.index(row["day"])][row["field"]] = float(row["updated"])
    taboo = set()
    for j, d in enumerate(D):
        if d not in CN:
            taboo.update(range(max(0, j - 1), j + 5))
    groups = {}
    for i, d in enumerate(D):
        groups.setdefault((d[:4], date.fromisoformat(d).weekday()), []).append(i)
    for r in REVISED if revised else RAW:
        i, j = D.index(r["buy"]), D.index(r["sell"])
        pool = groups[D[i][:4], date.fromisoformat(D[i]).weekday()]
        control = [
            direct(m, h, h + j - i)
            for h in pool
            if h + j - i < len(D) and taboo.isdisjoint(range(h, h + j - i + 1))
        ]
        gross = direct(m, i, j)
        net = (1 + gross) * (0.999 / 1.001) - 1
        assert len(control) == int(r["n"]) >= 33
        assert float(r["gross"]) == pytest.approx(gross, abs=1e-12)
        assert float(r["net"]) == pytest.approx(net, abs=1e-12)
        assert float(r["diff"]) == pytest.approx(net - mean(control), abs=1e-12)


def test_prices():
    assert vote([1, 1, 2, 2], 2) == 2 and vote([1, 1, 2], 2) == 1
    assert vote([2], 2) == 2
    v, changes = reconcile(M, S)
    assert sum(x["base"] != x["updated"] for x in changes) == 30
    assert v["consensus"][D.index("2009-10-02")]["open"] == 20.8
    assert v["consensus"][D.index("2009-04-06")]["close"] == 15.2
    assert Counter(r["status"] for r in read(HERE / "endpoints.csv")) == {
        "agree": 252,
        "differ": 4,
        "single": 4,
    }
    for k in "AC":
        for label, rows in [("original", RAW), ("consensus", REVISED)]:
            x = [r for r in rows if r["rule"] == k]
            for key in ["gross", "net", "diff"]:
                assert mean(float(r[key]) for r in x) == pytest.approx(
                    RES[label][k][key]
                )
    assert (
        sum(
            float(x["net"]) != float(y["net"])
            for x, y in zip(RAW, REVISED, strict=True)
        )
        == 1
    )


def test_legs():
    orig = read(OLD / "orders.csv")
    d = read(OLD / "daily.csv")
    pos = {r["day"]: i for i, r in enumerate(d)}
    legs = read(HERE / "legs.csv")
    assert len(legs) == 163 and sum(r["day"] in CN for r in legs) == 59
    for x in ORIGINAL:
        ref = next(r for r in orig if r["rule"] == x["rule"] and x["R"] == r["R"])
        assert all(x[f] == ref[f] for f in ["net", "gross", "buy", "sell", "diff"])
        assert (int(x["cn_open"]) == 0) == (x["R"] >= "2023-04-24")
        if x["rule"] != "A":
            continue
        units = 1 / float(d[pos[x["buy"]]]["open"])
        last = 1
        for j in range(pos[x["buy"]], pos[x["sell"]] + 1):
            q = d[j]
            if j > pos[x["buy"]]:
                units *= 1 + float(q["div"]) / float(q["close"])
            level = units * float(q["close"])
            leg = next(r for r in legs if r["day"] == q["day"])
            assert float(leg["contribution"]) == pytest.approx(level - last, abs=1e-12)
            last = level
        assert float(x["closed_contribution"]) + float(
            x["open_contribution"]
        ) == pytest.approx(float(x["gross"]), abs=1e-12)


def test_matched():
    for k in "AC":
        pre = [r for r in REVISED if r["rule"] == k]
        pure = [r for r in ORIGINAL if r["rule"] == k and int(r["cn_open"]) == 0]
        w = Counter(x["days"] for x in pure)
        freq = Counter(x["days"] for x in pre)
        assert set(w) == set("12345") and len(pure) == 17
        for key in ["diff", "gross"]:
            value = (
                sum(float(x[key]) * w[x["days"]] / freq[x["days"]] for x in pre) / 17
            )
            assert value == pytest.approx(RES["consensus"][k]["matched"]["pre_" + key])


def test_bootstrap():
    ids = np.random.default_rng(258).choice(15, size=(19999, 15))
    weights = np.stack([(ids == i).sum(axis=1) for i in range(15)], axis=1)
    for k in "AC":
        x = [r for r in REVISED if r["rule"] == k]
        years = [int(r["buy"][:4]) - 2000 for r in x]
        assert set(years) == set(range(15))
        vals = (
            weights[:, years]
            @ np.array([float(r["diff"]) for r in x])
            / weights[:, years].sum(axis=1)
        )
        np.testing.assert_allclose(
            np.percentile(vals, [2.5, 97.5]), RES["consensus"][k]["ci"], atol=1e-12
        )
