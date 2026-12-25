import math
from collections import Counter
from statistics import mean

import numpy as np
import pandas as pd
import pytest

from audit218 import events, external, note
from fetch218 import HERE, read
from source218 import classify, records, related, rows
from study218 import RULES, WIDTH, choose, rules
from time218 import classify as phase

E = events()
R = read("results.json")
TIMES = read("times.json.gz")


def test_sources():
    assert len(rows()) == 893 and len(records()) == 728
    assert all(classify(r) == "eligible" for r in records().values())
    assert all(
        classify({"code": "600000", "title": t}) != "eligible"
        for t in [
            "关于收到调查通知书",
            "中国证监会立案告知书进展",
            "收到公安机关立案告知书",
            "中国证监会调查结案通知书",
        ]
    )
    assert related("收到公司实控人通知") and not related("收到调查通知书")
    assert external("临时受托管理事务公告") and not external("证券公司收到立案告知书")
    assert len(read("pdf.json.gz")) == len(TIMES) == 728
    assert note(E)[0]["G_extremes"] == read("audit.json")["checks"]["G_extremes"]


def test_boundaries():
    r = rules(
        np.array([-0.01, -0.01001, -0.01]),
        np.array([-0.02, -0.02, -0.01999]),
        np.array([0, -0.02, 0.03]),
        np.array([True, False, False]),
    )
    assert list(r["G"]) == [True, False, False] and list(r["F"]) == [False, True, False]
    assert list(r["U"]) == [False, False, True] and np.all(r["R"] ^ r["W"])
    x = np.zeros((7, 5))
    x[1, 0] = 0.015001
    x[2, 0] = 0.015
    assert list(choose(x, 0, np.arange(7) > 0)) == [3, 4, 5]


def test_calendar():
    cal = pd.read_csv(HERE / "curves.csv.gz").query("rule=='A'").date.tolist()
    a = np.array(cal)
    assert a[-1] == "2023-09-28"
    assert (a[np.searchsorted(a, E.date)] == E.day).all()
    assert (a[np.searchsorted(a, E.date) + 1] == E.buy).all()
    assert not E.duplicated(["t", "j"]).any()
    assert set(E.id) == set(
        pd.read_csv(HERE / "coverage.csv", dtype={"id": str}).query("reason=='入选'").id
    )
    assert E.date.max() <= "2023-08-11"
    np.testing.assert_allclose((1 + E.gap) * (1 + E.intraday), E.ret + 1)
    assert (E[E.status == 1].net == 0).all()


def test_classification():
    assert list(E[list(RULES)].sum()) == [243, 45, 198, 25, 118, 18]
    assert (E.R == (E.relative >= -1e-10)).all()
    assert ((E.G | E.F) == (E.gap <= -0.02 + 1e-10)).all()
    assert (E.G == (E.F | E.G) & (E.ret >= E.gap / 2 - 1e-10)).all()
    assert not (E.G & E.F).any() and (E.R ^ E.W).all()
    assert (E.U == (E.R & ~E.other)).all()
    assert (E.V <= E.fullV).all() and (E.priorV <= E.prior_valid).all()


def test_peers():
    peers = pd.read_csv(HERE / "controls.csv.gz", dtype={"id": str, "peer": str})
    assert not peers.duplicated(["id", "peer"]).any()
    assert (np.abs(peers.filter(regex="_diff$").to_numpy()) <= WIDTH * (1 + 1e-8)).all()
    assert peers.groupby("id").size().max() == 3
    pool = pd.read_csv(HERE / "coverage.csv", dtype={"code": str})
    joined = peers.merge(E[["id", "day"]])
    assert not set(zip(joined.day, joined.peer)) & set(zip(pool.day, pool.code))
    np.testing.assert_allclose(
        peers.groupby("id").net.mean().reindex(E.id), E.peer_net, equal_nan=True
    )


@pytest.mark.parametrize("k", list(RULES))
def test_groups(k):
    z = E[E[k]]
    a = R["tests"][k]
    for field in ["net", "gross", "style", "industry", "tape"]:
        dates = {}
        for day, val in zip(z.day, z[field], strict=True):
            dates.setdefault(day, []).append(val)
        expected = a[field] if field in ["net", "gross"] else a[field]["mean"]
        assert mean(mean(x) for x in dates.values()) == pytest.approx(expected)
    assert z.day.nunique() == a["dates"] and a["n"] == a["matched"] == len(z)
    assert a["holm"] == 1 and not a["watch"]
    assert (z.net - z.peer_net).groupby(z.day).mean().mean() == pytest.approx(
        a["audit"]["peers"]["mean"]
    )
    orders = pd.read_csv(HERE / "orders.csv.gz", dtype={"code": str})
    o = orders[orders.rule == k]
    acct = a["account"]
    assert len(o) == acct["counts"]["buys"] and acct["end_positions"] == 0
    assert (o.raw_open <= o.budgeted_limit).all() and (o.buy < o.sell).all()
    assert math.isclose(1e6 + o.pnl.sum(), acct["nav"], abs_tol=0.001)
    c = pd.read_csv(HERE / "curves.csv.gz")
    c = c[c.rule == k]
    assert c.nav.iloc[-1] == pytest.approx(acct["nav"])
    assert (c.nav / c.nav.cummax() - 1).min() == pytest.approx(acct["maxdd"])


def test_timing():
    times = pd.read_csv(HERE / "timing.csv", dtype={"id": str})
    assert all(phase(r.day, r.date, TIMES[r.id]) == r.label for r in times.itertuples())
    assert Counter(times.label) == {
        "prior": 46,
        "unknown": 150,
        "early": 11,
        "in_session": 6,
        "late": 30,
    }
    assert (
        phase("d", "d", "09:15:00") == "in_session"
        and phase("d", "d", "15:00:00") == "late"
    )
    x = E.merge(times[["id", "label", "external"]])
    assert set(x[x.U & x.external].id) == {"1205992596", "1217299499", "1216809814"}
    assert x[x.U & ~x.external].groupby("day").net.mean().mean() == pytest.approx(
        read("audit.json")["rules"]["U"]["without"]["net"]
    )
    t = pd.read_csv(HERE / "shift.csv", dtype={"id": str})
    assert set(t.id) == set(x[x.label.isin(["late", "in_session"])].id)
    for k, g in t.groupby("label"):
        assert read("shift.json")[k]["kept"] == len(
            g[g.R & (g.next_relative >= -1e-10)]
        )
