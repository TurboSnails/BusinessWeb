import numpy as np
import pandas as pd
import pytest

from intraday200 import CODES, HERE, RULES, decisions, inputs, leg, read, signal, trade
from stats200 import contrast, hac, resample


def test_unrounded_ties():
    v = {
        k: {"bar": p, "p1030": p * 1.005, "ok": True, "volume": 50}
        for k, p in (("2", 2.0), ("1", 4.0))
    }
    h = {k: [50] * 20 for k in v}
    x = signal(v, h)
    assert (
        "U+" in x["picks"] and "W" not in x["picks"] and x["strong"] == x["weak"] == "1"
    )
    v["2"]["p1030"] = 1.990
    x = signal(v, h)
    assert x["picks"]["W"] == ["1"] and x["picks"]["L"] == ["2"]
    v["2"]["ok"] = False
    assert not signal(v, h)["picks"]


def test_rolling_signals():
    z = read(HERE / "bars.json.gz")["60"]
    op = pd.DataFrame({k: [v[1] for v in rows[::4]] for k, rows in z.items()})
    cl = pd.DataFrame({k: [v[4] for v in rows[::4]] for k, rows in z.items()})
    vol = pd.DataFrame({k: [v[5] for v in rows[::4]] for k, rows in z.items()})
    ratio = (vol / vol.rolling(20).median().shift()).median(axis=1)
    s = read(HERE / "signals.json.gz")
    for day, d in s["signals"].items():
        i = int(day)
        assert d["v"] == pytest.approx(ratio[i])
        pct = cl.loc[i] / op.loc[i] - 1
        assert d["m"] == pytest.approx(pct.mean())
        assert d["spread"] == pytest.approx(pct.max() - pct.min())
        if d["picks"]:
            if abs(d["m"]) >= 0.005:
                key = ("U" if d["m"] > 0 else "D") + ("+" if ratio[i] >= 1 else "-")
                assert set(d["picks"][key]) == set(CODES)
            assert ("L" in d["picks"]) == (d["spread"] >= 0.01)


def test_causal():
    ds, q, _ = inputs()
    base = decisions(ds, q)
    for k in CODES:
        q[k][42]["buy"] = 987
        q[k][42]["late"] = 987
        q[k][42]["close"] = 987
        q[k][43]["volume"] = 10**10
        q[k][43]["p1030"] = 999
    altered = decisions(ds, q)
    for i in range(20, 43):
        assert altered[i] == base[i]


def test_t_plus_one():
    q = [
        {
            "buy": 100.0,
            "ref": 100.0,
            "sell": 102.0,
            "close": 101.0,
            "open": 99.0,
            "cash": 0.0,
        }
        for _ in range(3)
    ]
    q[1].update(sell=90.5, cash=1.0)
    p = trade(q, 0, "buy")
    assert p["end"] == 2 and p["cash"] == 1
    x = leg(q, 0, p)
    assert x["gross"] == pytest.approx(0.03)
    assert x["delay"] == pytest.approx(0.115)
    assert x["net"] == pytest.approx((102 * 0.999 + 1) / 100.1 - 1)
    assert trade(q[:2], 0, "buy")["failed"]
    q[0]["buy"] = 109.5
    assert trade(q, 0, "buy") is None
    assert trade(q, 0, "buy", 0.195)["end"] == 1


def test_control_dates():
    a = pd.read_csv(HERE / "events.csv")
    for name in RULES:
        for c in ("A", "B"):
            u, v = contrast(a, name, c)
            if name in ("W", "L"):
                assert u.index.equals(v.index)
            elif c == "A":
                assert (
                    len(u.index.union(v.index)) == 1000
                    and u.index.intersection(v.index).empty
                )
            else:
                assert u.index.intersection(v.index).empty
    assert contrast(a, "U+", "B")[1].index.equals(contrast(a, "U-", "A")[0].index)


def test_disjoint_influence():
    a = pd.Series([0.1, 0.3, 0.2], index=[0, 4, 20])
    b = pd.Series([-0.2, 0.1], index=[2, 30])
    s = range(40)
    u = np.array(
        [
            ((a[i] - a.mean()) / len(a) if i in a else 0)
            - ((b[i] - b.mean()) / len(b) if i in b else 0)
            for i in s
        ]
    )
    var = sum(u[i] * u[j] * max(0, 1 - abs(i - j) / 11) for i in s for j in s)
    assert hac(a, b, s) == pytest.approx((a.mean() - b.mean()) / np.sqrt(var))
    assert resample(a, b, s) == resample(a, b, s)


def test_rebuild_account():
    ds, q, _ = inputs()
    summary = read(HERE / "books.json.gz")
    for name in [*RULES, "all"]:
        b = summary[name]
        funds = 1e6
        flows = np.zeros(len(ds))
        market = np.zeros(len(ds))
        for x in b["orders"]:
            i, j = x["i"], x["end"]
            assert j > i and x["qty"] % 100 == 0
            rows = q[x["code"]]
            flows[i] -= x["qty"] * rows[i]["buy"] * 1.001
            flows[j] += x["qty"] * rows[j]["sell"] * 0.999
            for h in range(i, j):
                market[h] += x["qty"] * rows[h]["close"]
            for h in range(i + 1, j + 1):
                flows[h] += x["qty"] * rows[h]["cash"]
        for h, (day, c, m, v) in enumerate(b["nav"], 20):
            funds += flows[h]
            assert (
                day == ds[h]
                and abs(v - market[h] - funds) < 1e-5
                and c >= 0
                and abs(m - market[h]) < 1e-5
            )
        assert abs(funds - 1e6 - b["summary"]["profit"]) < 1e-5


def test_extreme_and_overlap():
    z = read(HERE / "checks.json")
    assert set(z["volume"]) == {"2024-12-06"} and not z["decision_changes"]
    assert len(z["ratio_changes"]) == 4
    assert len([x for x in z["changed_quotes"] if x["entry"] == "buy"]) == 2
    for k, b in read(HERE / "books.json.gz").items():
        assert b["summary"]["profit"] == z["grid_profit"][k]


def test_segment_attribution():
    a = pd.read_csv(HERE / "events.csv")
    assert np.allclose(a.afternoon + a.overnight + a.morning + a.delay + a.cost, a.net)
    assert len(a[a.rule == "all"]) == 1000
    assert not any(r["watch"] for r in read(HERE / "results.json").values())
