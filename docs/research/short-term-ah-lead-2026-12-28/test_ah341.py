import json

import numpy as np
import pandas as pd
from panel341 import universe
from study341 import HERE, TESTS, digest, lib, signals


def read(name):
    return pd.read_csv(
        HERE / (name + ".csv.gz"),
        dtype={"code": str, "hk": str, "other_code": str},
        float_precision="round_trip",
    )


e = read("events")
r = json.loads((HERE / "results.json").read_text())
a = json.loads((HERE / "explain.json").read_text())


def test_threshold():
    x = np.array([0.01, 0.04, 0, -0.03, 0.05, 0.02, -0.04])
    y = np.array([0.04, 0.01, -0.03, 0, 0.05, 0.04999, -0.01])
    assert list(signals(x, y)) == ["H", "F", "none", "none", "none", "none", "none"]


def test_stale_code():
    u = universe()
    assert not u.hk.eq("06199").any()
    assert u.loc[u.hk == "06837", "code"].item() == "600837"
    assert set(read("pairs").hk) == set(u.hk)


def test_calendar():
    cal = read("calendar")
    assert (cal.common == (cal.a == cal.h)).all()
    both = cal[(cal.day >= "2016") & cal.a.notna() & cal.h.notna()]
    assert len(both) == 1789 and both.common.sum() == 1719
    assert e.day.isin(cal[cal.common].day).all()
    assert (e.day < e.buy).all() and (e.buy < "2023-11-01").all()


def test_raw():
    z = read("pairs")
    z["kind"] = signals(z.araw, z.hraw)
    assert z.kind.value_counts().to_dict() == {"H": 3002, "F": 2460, "none": 78074}
    s = read("selection")
    assert not s.duplicated(["day", "code"]).any()
    assert set(s.id) == set(e.id) | set(read("missing").id)
    assert e.id.is_unique
    assert (e.H ^ e.F).all()
    for k in ["H", "F"]:
        assert (e[k + "V"] == (e[k] & e.V)).all()
    assert (e.HQ == (e.H & (e.hvolume >= e.hmed * 2))).all()
    assert (e.FQ == (e.F & (e.avolume >= e.amed * 2))).all()


def test_haitong():
    z = read("missing")
    assert z.code.eq("600837").sum() == 67
    assert (z.code.eq("600837") == ~z.industryKnown).all()


def test_peers():
    p = read("peers")
    assert p.id.is_unique
    assert p.merge(read("selection"), on=["day", "code"]).empty
    f = e.merge(p, on=["day", "id"], suffixes=("", "_p"), validate="one_to_one")
    assert (f.other_code == f.code_p).all()
    assert abs(f.araw - f.araw_p).max() <= 0.01 + 1e-10
    for k in TESTS:
        g = f[f[k]]
        gap = (g.overnight - g.overnight_p).groupby(g.day).mean().dropna()
        assert len(gap) == a[k]["gap"]["n_days"]
        assert abs(gap.mean() - a[k]["gap"]["mean"]) < 1e-12
        assert (
            abs(
                (g.net - g.gross_p).groupby(g.day).mean().mean()
                - a[k]["match"]["vs_gross"]
            )
            < 1e-12
        )


def test_robustness():
    for k in TESTS:
        g = e[e[k]]
        d = g.groupby("day").net.mean()
        assert abs(d.nsmallest(len(d) - 10).mean() - a[k]["drop10"]) < 1e-12
        for key, h in [("clean", g[g.clean]), ("other", g[g.code != a[k]["topCode"]])]:
            s = a[k]["scenarios"][key]
            assert len(h) == s["n"] and h.day.nunique() == s["days"]
            assert abs(h.groupby("day").net.mean().mean() - s["net"]) < 1e-12


def test_screen():
    assert digest() == r["hash"]
    p = lib.holm({k: v["p"] for k, v in r["tests"].items()})
    for k in TESTS:
        v = r["tests"][k]
        assert v["holm"] == p[k] and not v["watch"]
        assert v["industry"]["mean"] < 0
        assert v["n"] == e[k].sum() == v["matched"]
        for j in ["net", "style", "tape", "industry"]:
            mu = e[e[k]].groupby("day")[j].mean().mean()
            assert abs(mu - (v[j] if j == "net" else v[j]["mean"])) < 1e-12


def test_book():
    orders = read("orders")
    fills = read("fills")
    for k in TESTS:
        b = orders[orders.rule == k]
        m = fills[fills.rule == k]
        assert len(m) == e[k].sum()
        assert len(b) == m.reason.eq("buys").sum()
        assert (b.buy < b.sell).all()
        assert (b.raw_open <= b.budgeted_limit).all()
        assert b.groupby("buy").size().max() <= 5
        assert abs(b.pnl.sum() - r["tests"][k]["account"]["net_profit"]) < 1e-6
        assert (
            abs(b.pnl.sum() - b.groupby("code").pnl.sum().max() - a[k]["withoutStock"])
            < 1e-6
        )


def test_adjustment():
    assert e.clean.equals(
        (abs(e.araw - e.aadj) < 0.001) & (abs(e.hraw - e.hadj) < 0.001)
    )
    assert np.allclose(e.aadj, e.ret)
