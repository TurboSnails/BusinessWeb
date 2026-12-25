from collections import Counter

import numpy as np
import pandas as pd
import pytest
from account196 import calendars, run
from market196 import (
    HERE,
    OLD,
    STAGES,
    bound,
    closest,
    read,
    through_second,
    trade,
    unpack,
)
from report196 import bounds, profile


def test_limits_and_missing_values():
    assert bound(100.987, True) == 121184
    assert bound(100.987, False) == 80790
    assert unpack([None, 100, -1, None, 2]) == [None, 100, 99, None, 101]
    ds = pd.bdate_range("2023-01-02", periods=25).strftime("%F").tolist()
    px = {d: (99.0, 100.0) for d in ds}
    px[ds[1]] = (100.0, 105.001)
    assert through_second(ds, px, 0) is None
    px[ds[1]] = (100.0, 81.0)
    assert through_second(ds, px, 0) == 97200
    assert trade(ds, px, 0, 97200) is None
    px[ds[1]] = (100.0, 100.0)
    px[ds[2]] = (105.001, 103.0)
    assert trade(ds, px, 0, 105000) is None
    assert trade(ds, px, 0, None)["buy"] == 105.001


def test_lower_limit_and_no_exit():
    ds = pd.bdate_range("2024-02-01", periods=25).strftime("%F").tolist()
    px = {d: (100.0, 100.0) for d in ds}
    px[ds[12]] = (80.0, 83.0)
    del px[ds[13]]
    t = trade(ds, px, 0, 105000)
    assert t["end"] == ds[14] and t["marks"][-2:] == [83, 83]
    t = trade(ds, {k: v for k, v in px.items() if k <= ds[12]}, 0, 105000)
    assert t["end"] == ds[22] and t["sell"] == 0 and t["marks"][-1] == 83


def test_ties_and_ranks():
    book = {k: [100, 100, 0] for k in "zghdcbae"}
    assert closest(book, "z") == list("abcde")
    book["a"][0] = 90
    assert closest(book, "z") == list("bcdeg")


def test_bootstrap():
    ds = list(range(50))
    y = pd.Series(np.sin(np.arange(50))).drop([3, 9, 11, 28])
    i = np.random.default_rng(196).integers(0, 50, (9999, 3))
    z = ((i[:, :, None] + np.arange(21)) % 50).reshape(9999, -1)[:, :50]
    assert np.allclose(
        bounds(y, ds),
        np.quantile(np.nanmean(y.reindex(ds).to_numpy()[z], axis=1), [0.025, 0.975]),
    )


def test_concentration():
    assert profile([1, 2, 3, -4])["to_zero"] == 1
    assert profile([3, 1, 1, -1])["to_zero"] == 2
    assert profile([-1, -2])["to_zero"] == 0


def test_no_cash_recycling():
    ds = pd.bdate_range("2020-02-01", periods=24).strftime("%F").tolist()

    def order(i, j):
        return {
            "entry": ds[j],
            "date": ds[j - 2],
            "size": 1,
            "code": str(i),
            "venue": "11",
            "end": ds[j + 10],
            "cap": 100.0,
            "buy": 100.0,
            "sell": 100.0,
            "marks": [100.0] * 10,
        }

    batch = [order(i, 2) for i in range(10)] + [order(11, 12)]
    assert run(ds, batch, 15)["skipped"] == ["11"]


@pytest.mark.parametrize("stage", ["first", "later"])
def test_reconstruction(stage):
    old = read(OLD / (STAGES[stage][0] + "execution.json.gz"))
    z = [r for r in read(HERE / "trades.json.gz") if r["stage"] == stage]
    assert {r["code"] for r in z} == set(old["orders"])
    for r in z:
        oldrow = old["orders"][r["code"]]
        assert ("buy" in r) == bool(oldrow["qty"])
        if not oldrow["qty"]:
            continue
        assert oldrow["net"] == pytest.approx(
            0.9985 * r["sell"] / (1.0015 * r["buy"]) - 1
        )
        assert len(r["controls"]) == 5
        assert r["matched"] == pytest.approx(np.mean(list(r["controls"].values())))
        assert all(c[:2] == r["venue"] and c != r["code"] for c in r["controls"])
        assert r["wide_mark"] >= r["wide"] and r["matched_mark"] >= r["matched"]
    book = read(HERE / "book.json.gz")[stage]["15"]
    assert [x["code"] for x in book["orders"]] == old["ledger"]["orders"]
    assert np.allclose(
        [x[-1] for x in book["path"]],
        [x[-1] for x in old["ledger"]["daily"]],
        rtol=0,
        atol=1e-6,
    )


def test_static_balances():
    book = read(HERE / "book.json.gz")
    dates = calendars()
    for part in book:
        for f, a in book[part].items():
            s = a["summary"]
            orders = pd.DataFrame(a["orders"])
            assert all(orders.qty % 10 == 0)
            assert (orders.cost <= 1e5).all()
            assert s["profit"] == pytest.approx(
                (orders.gross_pnl - orders.turnover * int(f) / 10000).sum()
            )
            assert s["breakeven_bps"] == pytest.approx(
                1e4 * orders.gross_pnl.sum() / orders.turnover.sum()
            )
            assert [r[0] for r in a["path"]] == dates[part]
            path = np.array([r[-1] for r in a["path"]])
            assert path[-1] == pytest.approx(s["profit"] + 1e6)
            assert s["drawdown"] == pytest.approx(
                (path / np.maximum.accumulate(path)).min() - 1
            )


def test_aggregation():
    df = pd.read_csv(HERE / "pnl.csv")
    r = read(HERE / "results.json")["all"]
    assert Counter(df.venue) == {int(v): r[v]["n"] for v in ["11", "12"]}
    for label, g in [
        ("total", df),
        ("11", df[df.venue == 11]),
        ("12", df[df.venue == 12]),
    ]:
        z = r[label]
        assert z["trade"]["ex5"] == pytest.approx(g.pnl.sum() - g.pnl.nlargest(5).sum())
        byday = g.groupby("date")
        assert z["day"]["ex10"] == pytest.approx(
            g.pnl.sum() - byday.pnl.sum().nlargest(10).sum()
        )
        assert z["matched"]["excess"] == pytest.approx(byday.vs_same.mean().mean())
        assert z["wide_mark"]["gross_amount"] == pytest.approx(
            (g.wide_mark * g.cost).sum()
        )
    assert np.prod([1 + x for x in r["calendar_returns"].values()]) == pytest.approx(
        1 + df.pnl.sum() / 1e6
    )
