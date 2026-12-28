"""Boundary cases, timing, pair matches, screening and book consistency."""

import json

import numpy as np
import pandas as pd
from explain342 import read
from matching342 import nearest
from source342 import events, tag
from study342 import HERE, TESTS, assign, base, digest


def test_title():
    for title in ["股票交易异常波动的公告", "关于股票 异常波动公告暨风险提示公告"]:
        assert tag("600000", title) == "notice"
    for text in [
        "股票交易异常波动公告的更正",
        "关于股票异常波动的回复函公告",
        "债券及股票异常波动的公告",
        "股票交易异常波动问询函",
        "未构成股票异常波动的公告",
        "股票波动公告",
    ]:
        assert tag("000001", text) != "notice"
    assert tag("900001", "股票交易异常波动公告") == "market"


def test_dates():
    days = pd.date_range("2023-01-06", periods=4, freq="B")
    frame = pd.DataFrame(
        {
            "code": ["000001"] * 4,
            "id": ["23", "14", "13", "17"],
            "date": ["2023-01-07", "2023-01-09", "2023-01-08", "2023-01-11"],
        }
    )
    out = events(frame, days)
    assert (
        out.id.tolist() == ["13", "17"]
        and out.t.tolist() == [1, 3]
        and out.since.iloc[-1] == 2
    )


def test_threshold():
    z = pd.DataFrame(
        {
            "before": [-0.1, 0.1, -0.0999999, 0.0999999, -0.3, 0.2],
            "ret": [0, 0.005, 0.02, -0.02, 0.001, -0.1],
            "V": [True, True, False, False, False, False],
        }
    )
    y = assign(z)
    assert y.index.tolist() == [0, 1, 4, 5]
    assert y.DN.tolist() == [True, False, False, False]
    assert y.UP.tolist() == [False, True, False, False]
    assert y.DV.equals(y.DN) and y.UV.equals(y.UP)


def test_nearest():
    codes = np.array(["000004", "000003", "600002", "000005", "000006"])
    a = np.array([0.13, 0.13, 0.10, 0.131, 0.1])
    b = np.array([0.02, 0.02, 0, 0, 0.021])
    assert nearest("000001", 0.1, 0, codes, a, b) == 1
    assert nearest("300001", 0.1, 0, codes, a, b) is None
    assert (
        nearest(
            "000001",
            0.1,
            0,
            codes,
            np.array([0.13, 0.10, 0.10, 0.12, 0.14]),
            np.array([0, 0.019, 0, 0.010, 0]),
        )
        == 3
    )


def test_source():
    r = json.loads((HERE / "results.json").read_text())
    assert r["hash"] == digest()
    annual = r["stats"]["counts"]["abnormal"]
    assert sorted(map(int, annual)) == list(range(2011, 2024))
    assert all(n == seen for n, seen in annual.values())
    e = read("events")
    z = read("selection")
    assert z.id.is_unique and not z.duplicated(["code", "t"]).any()
    assert e.id.is_unique and e.id.isin(z.id).all()
    assert (z.day >= z.date).all() and (z.buy > z.day).all()
    assert z.buy.max() < "2023-11-01" and r["last"] < "2023-11-01"
    assert (
        z.date
        == z[["stamp", "path"]]
        .assign(stamp=z.stamp.str[:10], path=z.path.str.split("/").str[1])
        .max(axis=1)
    ).all()


def test_subsets():
    e = read("events")
    assert (e.D ^ e.U).all()
    for k in "DU":
        assert (e[k + "P"] == (e[k] & (e.ret > 1e-10))).all()
        assert (e[k + "N"] == (e[k] & (e.ret <= 1e-10))).all()
        assert (e[k + "V"] == (e[k] & e.V)).all()
        assert ((-1 if k == "D" else 1) * e.loc[e[k], "before"] >= 0.1 - 1e-10).all()


def test_pair():
    e = read("events")
    z = read("selection")
    p = e.dropna(subset=["peer_code"])
    assert p.merge(z, left_on=["day", "peer_code"], right_on=["day", "code"]).empty
    assert (p.code.str[:2] == p.peer_code.str[:2]).all()
    assert (abs(p.before - p.peer_before) <= 0.03 + 1e-10).all()
    assert (abs(p.ret - p.peer_ret) <= 0.02 + 1e-10).all()
    a = json.loads((HERE / "explain.json").read_text())
    for k in TESTS:
        w = p[p[k]]
        pair = a[k]["scenarios"]["paired"]
        assert len(w) == pair["n"]
        if len(w):
            assert (
                abs((w.net - w.peer_net).groupby(w.day).mean().mean() - pair["both"])
                < 1e-11
            )


def test_screen():
    r = json.loads((HERE / "results.json").read_text())["tests"]
    assert list(r) == TESTS
    e = read("events")
    running = 0
    for i, k in enumerate(sorted(r, key=lambda k: r[k]["p"])):
        v = r[k]
        g = e[e[k]].dropna(subset=base.REFS)
        running = max(running, min(1, (len(r) - i) * v["p"]))
        assert abs(running - v["holm"]) < 1e-11
        assert len(g) == v["matched"] and g.day.nunique() == v["dates"]
        assert abs(g.groupby("day").net.mean().mean() - v["net"]) < 1e-11
        for col in base.REFS:
            assert abs(g.groupby("day")[col].mean().mean() - v[col]["mean"]) < 1e-11
        if v["watch"]:
            assert v["screen"] and running <= 0.05
            assert v["account"]["nav"] > 1e6 and v["delay"]["nav"] > 1e6


def test_omissions():
    e = read("events").sort_values(["day", "code"])
    a = json.loads((HERE / "explain.json").read_text())
    first = e.drop_duplicates(["code", "kind"])
    for k in TESTS:
        g = e[e[k]].dropna(subset=base.REFS)
        for mode, z in [
            ("first", g[g.id.isin(first.id)]),
            ("fresh", g[g.since.fillna(999) > 20]),
            ("non15", g[~g.day.str.startswith("2015")]),
        ]:
            h = a[k]["scenarios"][mode]
            assert h["n"] == len(z) and h["days"] == z.day.nunique()
            if len(z):
                assert abs(z.groupby("day").net.mean().mean() - h["net"]) < 1e-11


def test_book():
    orders = read("orders")
    fills = read("fills")
    lim = read("limits")
    assert not orders.duplicated(["rule", "buy", "code"]).any()
    assert not fills.duplicated(["rule", "id"]).any()
    assert not fills.loc[fills.id.isin(lim[lim.upper].id), "paid"].notna().any()
    r = json.loads((HERE / "results.json").read_text())["tests"]
    a = json.loads((HERE / "audit.json").read_text())["accounts"]
    for k, v in r.items():
        b = orders[orders.rule == k]
        assert abs(1e6 + b.pnl.sum() - v["account"]["nav"]) < 1e-5
        assert (
            len(b) == a[k]["trades"] == (fills[fills.rule == k].reason == "buys").sum()
        )


def test_post_checks():
    post = json.loads((HERE / "check.json").read_text())
    e = read("events").dropna(subset=base.REFS)
    for k in ("D", "U"):
        y = e[e[k]]
        both = post[k]["both"]
        d = y[y.V].groupby("day").net.mean() - y[~y.V].groupby("day").net.mean()
        assert d.count() == both["days"] and abs(d.mean() - both["diff"]) < 1e-12
    dv = e[e.DV].groupby("day").net.mean()
    best = pd.read_csv(HERE / "best.csv")
    assert set(best.day) == set(dv.nlargest(2).index)
    assert abs(best.pnl.sum() - post["DV"]["profit"]) < 1e-7


def test_report():
    r = json.loads((HERE / "results.json").read_text())["tests"]
    meta = json.loads((HERE / "explain.json").read_text())
    rows = (
        (HERE / "RESULTS.md")
        .read_text()
        .replace("−", "-")
        .replace(",", "")
        .splitlines()
    )
    for k, v in r.items():
        stats = meta[k]["scenarios"]
        row = next(line for line in rows if line.startswith("|" + k + " ")).split("|")[
            3:-1
        ]
        expected = [
            stats["all"][col] for col in ["before", "ret", "overnight", "gross", "net"]
        ] + [stats["non15"]["net"]]
        assert row == [f"{val * 100:+.3f}%" for val in expected]
        ref, book = [
            line.split("|")[2:-1] for line in rows if line.startswith("|" + k + "|")
        ]
        for cell, col in zip(ref[:3], ["industry", "style", "tape"], strict=True):
            assert cell == f"{100 * v[col]['mean']:.3f} ({v[col]['t_hac']:.2f})"
        assert ref[-1] == f"{stats['paired']['both'] * 100:+.3f}"
        assert book[0] == str(v["account"]["counts"]["buys"])
        assert book[1:4] == [
            f"{v[case]['nav'] - 1e6:+.0f}" for case in ["account", "delay", "double"]
        ]
        assert book[-1] == f"{v['account']['maxdd'] * 100:.2f}%"
