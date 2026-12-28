import json
from datetime import timedelta

import numpy as np
import pandas as pd
import pytest
from fetch340 import DAYS, HERE, tasks
from quotes340 import prices, read
from study340 import account, base, blocks


def get(file):
    return json.loads((HERE / (file + ".json")).read_text())


def csv(file):
    return pd.read_csv(
        HERE / (file + ".csv.gz"), parse_dates=["day"], float_precision="round_trip"
    )


def test_files():
    archived = get("sources")
    assert len(archived) == 1190 == len(dict(tasks()))
    assert {r["file"]: r["url"] for r in archived} == dict(tasks())
    assert all(len(r["sha256"]) == 64 for r in archived)
    for m in get("meta").values():
        assert m["recentN"] == 208 and m["maxDiff"] == 0


def test_signal():
    assert list(
        base.signal(np.array([0.00035999, 0.00036, 0.000360001, 0.00036001]), 10)
    ) == [False, False, False, True]


def test_proxy():
    x = pd.DataFrame(
        {
            "open": 1,
            "high": 3,
            "low": 1,
            "close": 3,
            "qty": [1.0, 1.0, 2.0, 4.0, 2.0],
            "vol_quote": [1.0, 2.0, 4.0, 10.0, 6.0],
        },
        index=pd.date_range("2025-01-01", periods=5, freq="min"),
    )
    assert prices(x).price.iloc[0] == 2.3
    x.iloc[0, -1] = np.nan
    assert prices(x).price.iloc[0] == 2
    assert prices(x.iloc[1:]).empty
    assert prices(x.assign(qty=0)).empty


def test_months():
    idx = blocks()
    assert idx.shape == (19999, 57)
    assert set(idx.flat) == set(range(24, 81))
    assert (np.diff(idx[:, :56].reshape(-1, 7), axis=1) % 57 == 1).all()


@pytest.mark.parametrize("coin", ["BTC", "ETH"])
def test_panel(coin):
    d, high, coverage = read(coin)
    assert len(high) == 41664 and d.index.equals(DAYS)
    assert coverage["spot17"]["exact"] == 1199
    assert pd.isna(d.loc["2022-12-18", "f"])
    assert pd.isna(d.loc["2022-06-01", "spot17"])
    b = base.windows(d, high, 10)
    assert len(b) == 1726
    first = b.iloc[0]
    assert first.cash == pytest.approx(d.cash.iloc[1:11].sum())
    assert first.high == high.loc["2022-03-01 17:00":"2022-03-11 17:00"].max()


@pytest.mark.parametrize("coin", ["BTC", "ETH"])
def test_overlap(coin):
    e = csv("events")
    z = e[(e.coin == coin) & (e.hour == 17)].set_index("day")
    row = z[z.active].iloc[0]
    t = pd.Timestamp("2024-01-01")
    synth = pd.DataFrame(
        [row] * 4, index=[t + timedelta(days=i) for i in [0, 1, 10, 11]]
    )
    assert list(account(synth).index) == [t, t + timedelta(days=11)]
    c = csv("common")
    c = c[c.coin == coin].set_index("day")
    stats = get("results")[coin]
    assert len(z) == 1722 and len(c) == stats["matched"]
    for venue, v in stats["groups"].items():
        n = c[["OKX", "Bybit", "Binance"]].sum(axis=1).where(c[venue], 0)
        for i, g in v.items():
            returns = c.loc[n == int(i), venue + "Net"]
            assert len(returns) == g["n"]
            assert returns.mean() == pytest.approx(g["unit"])


@pytest.mark.parametrize("coin", ["BTC", "ETH"])
def test_accounts(coin):
    r = get("results")[coin]
    a = get("audit")[coin]
    assert a["verified"] == 3444
    book = csv("orders")
    for k, g in book[book.coin == coin].groupby("mode"):
        s = r["accounts"][k]
        assert len(g) == s["n"]
        np.testing.assert_allclose(g.nav, 10000 + (g.cash + g.basis - g.fees).cumsum())
        assert g.pnl.sum() == pytest.approx(s["net"])
        assert g.after4.sum() == pytest.approx(s["after4"])
    for key in ["counts", "annual", "episodes"]:
        groups = a[key] if key == "episodes" else a[key].values()
        assert sum(g["signals"] for g in groups) == r["base"]["n"]
        assert sum(g["orders"] for g in groups) == r["accounts"]["normal"]["n"]
        assert sum(g["net"] for g in groups) == pytest.approx(
            r["accounts"]["normal"]["net"]
        )
    assert not r["watch"] and not r["gates"]["sample"] and not r["gates"]["profit"]
