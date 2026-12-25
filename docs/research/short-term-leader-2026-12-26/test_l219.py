"""Synthetic timing tests and reconciliation of L-219 outputs."""

import hashlib
import json
from types import SimpleNamespace

import numpy as np
import pandas as pd
import pytest

from audit219 import events, pair, read
from leader219 import HERE, WIDTH, controls, lagged, qualify, rank


def table(name):
    return pd.read_csv(
        HERE / (name + ".csv.gz"),
        dtype={"code": str, "leader": str, "partner": str, "ref": str},
        float_precision="round_trip",
    )


def test_lag_cutoff_and_validity():
    a = np.full((80, 5), np.nan)
    x = np.random.default_rng(219).normal(size=60)
    a[9:69, 0] = x
    a[10:70, 1] = x
    a[10:55, 2] = -x[:45]
    a[10:54, 3] = x[:44]
    a[10:70, 4] = 0.1
    j = np.arange(1, 5)
    corr, n = lagged(a, 70, 0, j)
    assert list(n) == [60, 45, 44, 60]
    np.testing.assert_allclose(corr, [1.0, -1.0, np.nan, np.nan])
    a[69:, 0] = 0.4
    a[70:, 1:] = 10
    np.testing.assert_allclose(lagged(a, 70, 0, j)[0], corr)


def test_leader_no_replacement():
    ones = np.ones((2, 10))
    m = SimpleNamespace(
        pool=ones.astype(bool), cap=ones.copy(), amt=ones * 1.5, adv=ones
    )
    m.cap[0, 2:4] = 2
    m.cap[1, 4] = 7
    levels = ones.astype(int)
    r = np.full(10, 0.02)
    r[[2, 3]] = 0.05
    r[4] = -0.01
    assert qualify(m, 1, levels, r)[1][0][1] == 2
    m.pool[1, 2] = False
    assert not qualify(m, 1, levels, r)[1]
    m.pool[1, 2] = True
    levels[1, 2] = 2
    assert not qualify(m, 1, levels, r)[1]


def test_ties_and_controls():
    assert list(rank(np.array([2, 1, 3]), np.array([0.3 + 1e-14, 0.3, 0.4]))) == [
        2,
        1,
        0,
    ]
    d = np.array([0.0, 0.9, 0.5, 0.5, 1.0001, 1.0])[:, None] * WIDTH
    assert list(controls(d, 0, np.arange(1, 6))) == [2, 3, 1]
    assert list(controls(d, 0, np.arange(4, 6))) == [5]


def test_membership():
    s = table("triggers")
    assert s.groupby("side").size().to_dict() == {-1: 1434, 1: 4067}
    assert (s["count"] >= 8).all() and (s.ratio >= 1.5 - 1e-10).all()
    assert (s.side * s.change >= 0.05 - 1e-10).all()
    assert (s.side * (s.change - s.industry_move) >= 0.03 - 1e-10).all()
    x = table("events")
    assert not x.duplicated(["t", "j"]).any()
    assert x.obs.between(45, 60).all() and (x["count"] >= 3).all()
    f = x.merge(s, on=["t", "date", "sector", "leader", "side"], validate="m:1")
    assert len(f) == len(x) == s.picks.sum()
    assert ((f.change - f.ret) * f.side >= 0.02 - 1e-10).all()
    assert (f.rule.str.startswith("L") == (f.ret <= f.market + 1e-10)).all()
    assert f.loc[f.side < 0, "net"].isna().all()
    z = pair(x)
    assert (z.score_h >= z.score_b - 1e-12).all()
    np.testing.assert_allclose(z.B_net_h, z.net_b)
    np.testing.assert_allclose(z.B_b, z.gross_h)


def test_other_sector():
    r = table("controls")
    s = table("triggers").query("side==1")
    assert r.merge(s, on=["t", "sector"]).empty
    assert not r.duplicated(["t", "code", "ref"]).any()
    x = table("events").query("side==1")
    y = x.merge(r, on=["t", "code"], suffixes=("", "_ref"), validate="1:m")
    assert len(y) == len(r)
    assert (y.sector.str.split("|").str[1] == y.sector_ref.str.split("|").str[1]).all()
    for key, w in zip(["ret", "mom", "logcap", "logvol"], WIDTH, strict=True):
        assert ((y[key] - y[key + "_ref"]).abs() <= w * (1 + 1e-8)).all()
    g = y.groupby(["t", "code"])
    assert g.size().max() <= 3 and g.ngroups == x.C.notna().sum()
    np.testing.assert_allclose(g.C.first(), g.gross_ref.mean())
    np.testing.assert_allclose(g.C_net.first(), g.net_ref.mean())


def test_annual_replica():
    x = events().query("date.dt.year==2022")
    v = read("verify.json")
    ids = sorted(x[["t", "sector", "rule", "code"]].values.tolist())
    assert len(x) == v["picks"] and (x.side == 1).sum() == v["traded"]
    assert hashlib.sha256(json.dumps(ids).encode()).hexdigest() == v["digest"]


def test_returns():
    f = events().query("side==1")
    assert len(f) == 14166
    assert (f[f.status == 1].net == 0).all()
    for k, x in f.groupby("rule"):
        r = read("results.json")["tests"][k]
        assert r["net"] == pytest.approx(x.groupby("date").net.mean().mean())
        assert r["holm"] == 1 and not r["watch"]
        for key, d in r["tests"].items():
            assert d["mean"] == pytest.approx(
                (x.net - x[key]).groupby(x.date).mean().mean()
            )
        z = x[x.P2.eq(True)]
        t = read("reasons.json")["signals"][k]["yes"]
        assert t["n"] == len(z)
        assert t["trim"] == pytest.approx(
            z.groupby("date").net.mean().sort_values().iloc[:-10].mean()
        )


def test_additive():
    f = table("opening")
    for c, g in f.groupby("cohort"):
        r = read("reasons.json")["opening"][c]
        assert len(g) == r["n"]
        for s in ["_b", "_h"]:
            np.testing.assert_allclose(
                g["intraday" + s] + g["overnight" + s], g["gross1" + s], atol=1e-12
            )
            assert (g["net1" + s] < g["gross1" + s]).all()
        assert r["net1"]["diff"] == pytest.approx(
            (g.net1_h - g.net1_b).groupby(g.date).mean().mean()
        )


def test_orders_and_cash():
    paths = read("paths.json.gz")
    for k, x in table("orders").groupby("rule"):
        d = pd.DataFrame(
            paths[k]["path"], columns=["day", "cash", "exposure", "nav"]
        ).set_index("day")
        assert x.groupby("buy").size().max() <= 5 and (x.buy < x.sell).all()
        assert (
            x.paid.to_numpy()
            <= d.nav.shift(1, fill_value=1e6).loc[x.buy].to_numpy() * 0.03 + 1e-6
        ).all()
        inflow = x.groupby("sell").received.sum().reindex(d.index, fill_value=0)
        outflow = x.groupby("buy").paid.sum().reindex(d.index, fill_value=0)
        np.testing.assert_allclose(
            1e6 + (inflow - outflow).cumsum(), d.cash, atol=1e-5, rtol=0
        )
        np.testing.assert_allclose(d.cash + d.exposure, d.nav)
        prof = x.groupby("buy").profit.sum()
        assert read("reasons.json")["book"][k]["rest"] == pytest.approx(
            prof.sum() - prof.nlargest(10).sum()
        )
        assert d.nav.iloc[-1] == pytest.approx(1e6 + prof.sum())


def test_viewer_windows():
    from render219 import build

    for key, rows in build().items():
        assert len(rows) == 17
        for a, b in rows.values():
            assert a["count"] >= a["days"] > 0
            if key.startswith("up"):
                assert "net" in b and b["count"] >= a["count"]
            else:
                assert b is None
