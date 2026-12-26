from types import SimpleNamespace

import numpy as np
import pandas as pd
import pytest

from convert227 import (
    DS,
    HERE,
    IX,
    amount,
    discount,
    exit_path,
    flagged,
    floor_hit,
    process,
    read,
    result,
)
from coverage227 import implied
from stats227 import holm, infer


def row(o, c, ref=10):
    return SimpleNamespace(
        open=o, close=c, limit_ratio=0.1, ref_close=ref, adj_factor=1.0
    )


def test_exact_threshold():
    assert discount(99, 10, 1000) and not discount(99.001, 10, 1000)
    assert discount(148.5, 15, 1000)
    assert not discount(148.501, 15, 1000)


def test_warning_known_yesterday():
    assert flagged("2023-08-01", ["2023-07-02", "2023-08-01"])
    assert not flagged("2023-08-01", ["2023-07-01", "2023-08-01"])


def test_rounding():
    assert floor_hit(row(9.05, 10, 10.05))
    assert not floor_hit(row(9.06, 10, 10.05))
    assert amount(100, 0.0015) == 990
    qty, units, paid, receipt, net = result(202.5, 212.604, 18.10, True, 985)
    assert (qty, units) == (460, 4670)
    assert paid == pytest.approx(93289.725)
    assert receipt == pytest.approx(84315.6825)
    assert net == pytest.approx(-0.096195, abs=0.000001)


def test_rounded_premium_inverse():
    assert implied(10.0, 100.0, 100.0) == 1000
    assert implied(900.0, 100.0, 100.0) is None
    assert implied(10.0, 100.0, 10000 * 100 / 10005) is None


def test_deferred_sales():
    i = IX["2023-01-05"]
    q = {DS[i]: row(10, 10), DS[i + 1]: row(9, 9), DS[i + 3]: row(9.1, 10, 9)}
    assert exit_path(q, i, True) == (DS[i + 3], 9.1, [10, 9, 9])
    d, v, marks = exit_path({DS[i]: q[DS[i]]}, i, True, 1)
    assert (d, v, len(marks)) == (DS[i + 12], 0.0, 12)


def test_open_not_used_to_choose():
    i = IX["2023-01-05"]
    d = DS[i]
    r = {
        "entry": d,
        "code": "x",
        "stock": "y",
        "prev": DS[i - 1],
        "prev_cb": 100.0,
        "cp": 1000,
        "cap": 105.0,
    }
    q = {"x": {d: (105, 102, 1), DS[i + 1]: (102, 103, 1)}}
    s = {
        "y": {
            DS[i - 1]: row(10.5, 10.5),
            d: row(9.5, 10),
            DS[i + 1]: row(10, 11),
            DS[i + 2]: row(11, 11),
        }
    }
    a = process(r, q, s, {"x": {d: 1000}})
    assert a["open_discount"] < 0 and a["converted"] and a["net"] < 0
    b = process(r, q, s, {"x": {d: 999}})
    assert not b["converted"] and b["net"] == b["fail"]
    q["x"][d] = (105.001, 102, 1)
    assert process(r, q, s, {"x": {d: 1000}})["net"] == 0


def test_holm_and_hac():
    assert holm({"A": 0.02, "B": 0.035}) == {"A": 0.04, "B": 0.04}
    days = DS[IX["2019-01-02"] : IX["2019-06-03"] : 3]
    z = pd.Series(np.arange(len(days)) * 0.001, index=days)
    lag = np.array([IX[d] for d in z.index])
    w = np.maximum(0, 1 - np.abs(lag[:, None] - lag) / 21)
    v = z.values - z.mean()
    assert infer(z)["t"] == pytest.approx(z.mean() * len(z) / np.sqrt(v @ w @ v))


def test_cash_and_share_reconciliation():
    events = read(HERE / "orders.json.gz")
    results = read(HERE / "results.json")
    acc = pd.read_csv(HERE / "account.csv", dtype={"code": str})
    daily = pd.read_csv(HERE / "balances.csv")
    ref = {(t["entry"], t["code"]): t for t in events}
    assert len(ref) == len(events) == len(acc)
    for k, g in acc.groupby("rule"):
        d = daily[daily.rule == k].set_index("day")
        cf = pd.Series(0.0, index=d.index)
        for t in g[g.status == "fill"].itertuples():
            x = ref[t.entry, t.code]
            n = x["qty"]
            cf[t.entry] -= n * x["buy"] * 1.0015
            units = int(n * 100 / (x["cp"] / 100) + 1e-7) if x["converted"] else n
            assert units == x["units"]
            cf[x["end"]] += units * x["sell"] * (0.9975 if x["converted"] else 0.9985)
        np.testing.assert_allclose(cf.cumsum() + 1e6, d.cash, rtol=0, atol=1e-6)
        assert cf.sum() == pytest.approx(results[k]["account"]["profit"], abs=1e-6)


def test_strict_time_and_no_post_entry_screen():
    f = pd.read_csv(HERE / "events.csv")
    assert (f.since <= f.prev).all() and (f.prev < f.entry).all()
    assert (f.prev_discount >= 0.01 - 1e-10).all()
    for field in ("end", "bond_end", "late_end"):
        assert f[field].dropna().max() < "2023-11-01"
    assert len(f[f.converted & (f.open_discount < 0)]) > 0
    assert np.allclose(f.loc[~f.filled, "net"], 0)
    assert np.allclose(
        f.loc[f.filled, "receipt"] / f.loc[f.filled, "paid"] - 1, f.loc[f.filled, "net"]
    )


def test_coverage():
    x = pd.read_csv(HERE / "signals.csv")
    y = pd.read_csv(HERE / "extra_signals.csv")
    assert set(zip(x.entry, x.code)) <= set(zip(y.entry, y.code))
    assert y[["entry", "code"]].duplicated().sum() == 0
    for prefix in ("", "extra_"):
        t = pd.read_csv(HERE / (prefix + "selection.csv"))
        assert (t.eligible == t.missing_st + t.parity_mismatch + t.checked).all()
        assert (t.discount == t.pause + t.U + t.O).all()
