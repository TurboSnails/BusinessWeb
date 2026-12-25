"""Audit recorded prices, quantities, flows, marks and reset boundaries."""

import json

import numpy as np
import pandas as pd
import pytest

import book210 as b
from audit210 import interval


@pytest.fixture(scope="module")
def tape():
    return b.tapes()


@pytest.fixture(scope="module")
def inputs():
    from events209 import market

    return (
        pd.read_csv(b.HERE / "orders.csv.gz", dtype={"code": str}),
        pd.read_csv(b.HERE / "daily.csv.gz"),
        market()[1],
    )


def test_full_originals(tape):
    b.verify(tape)


@pytest.mark.parametrize("case", list(b.CASES))
def test_quotes_and_cash(inputs, case):
    tickets, nav, q = inputs
    idx = {d: i for i, d in enumerate(b.DAYS)}
    fee = b.CASES[case][1]
    for name in ["M", "R", "MR"]:
        t = tickets[(tickets.scenario == case) & (tickets.book == name)]
        a = nav[(nav.scenario == case) & (nav.book == name)]
        assert a.date.tolist() == b.DAYS
        assert not t.uid.duplicated().any()
        f = t[t.pnl.notna()]
        assert set(f.status) == {"exit"}
        ledger = np.zeros((len(a), 4))
        for r in f.itertuples():
            k = r.code
            i, j = idx[r.entry], idx[r.end]
            assert q[k][r.entry][0] == r.buy <= r.cap and q[k][r.end][0] == r.sell
            assert r.qty % 10 == 0 and r.qty * r.cap * (1 + fee) <= 1e5 < (
                r.qty + 10
            ) * r.cap * (1 + fee)
            cost = r.qty * r.buy * (1 + fee)
            sale = r.qty * r.sell * (1 - fee)
            assert abs(cost - r.cost) < 1e-6 and abs(sale - cost - r.pnl) < 1e-6
            assert abs(r.etf - cost * (b.ETF[r.end] / b.ETF[r.entry] - 1)) < 1e-6
            ledger[i, 0] -= cost
            ledger[j, 0] += sale
            mark = r.buy
            for h in range(i, j):
                mark = q[k].get(b.DAYS[h], (None, mark))[1]
                ledger[h, 1] += r.qty * mark
            ledger[j, 2 + (r.leg == "R")] += r.pnl
        cash = ledger[:, 0].cumsum() + b.CAPITAL
        np.testing.assert_allclose(cash, a.cash, atol=1e-5, rtol=0)
        np.testing.assert_allclose(cash + ledger[:, 1], a.equity, atol=1e-5, rtol=0)
        np.testing.assert_allclose(
            ledger[:, 2:].sum(axis=0), a[["M", "R"]].iloc[-1], atol=1e-5, rtol=0
        )
        prev = dict(zip(b.DAYS, [b.CAPITAL, *cash[:-1]]))
        for d, day in t.groupby("entry"):
            assert (day.available - prev[d]).abs().max() < 1e-5
            assert len(day[~day.status.isin(["holding", "cash"])]) <= int(prev[d] / 1e5)
            assert (
                day.code.tolist()
                == day.sort_values(["size", "code", "leg"])
                .sort_values("size", ascending=False, kind="stable")
                .code.tolist()
            )


def test_slots():
    # Ten orders use all ten slots even if one does not fill. Five days
    # later the sale proceeds cannot fund an order in that same auction.
    def make(i, j=0):
        t = {
            "entry": b.DAYS[j],
            "end": b.DAYS[j + 5],
            "status": "exit",
            "cap": 99.0,
            "buy": 99.0,
            "sell": 99.0,
            "marks": [99.0] * 5,
        }
        return {
            "uid": str(i),
            "code": str(i),
            "leg": "M",
            "primary": t,
            "size": 100 - i,
        }

    rows = [make(i) for i in range(11)]
    rows[1]["primary"] = {"entry": b.DAYS[0], "cap": 99.0, "status": "limit"}
    rows.extend([make(11, 5), make(12, 5), make(13, 6)])
    t, d = b.replay(rows, "M", "base", b.DAYS[:12])
    assert t.loc[["10", "11", "12", "13"], "status"].tolist() == [
        "cash",
        "exit",
        "cash",
        "exit",
    ]
    assert d.cash.min() >= 0


def test_joint_account_identity(inputs):
    orders, _, _ = inputs
    changes = pd.read_csv(b.HERE / "conflicts.csv")
    results = json.loads((b.HERE / "results.json").read_text())
    for c, z in results.items():
        t = orders[orders.scenario == c]
        diff = t[t.book == "MR"].pnl.sum() - t[t.book != "MR"].pnl.sum()
        assert abs(diff - changes[changes.scenario == c].effect.sum()) < 1e-4
        assert abs(diff - z["changes"]["change"]) < 1e-5
        for name in ("M", "R", "MR"):
            f = t[(t.book == name) & t.pnl.notna()]
            x = f.groupby("entry").pnl.sum().nlargest(20)
            assert abs(f.pnl.sum() - x.sum() - z[name]["remove20"]) < 1e-5


def test_boundaries(inputs):
    _, d, _ = inputs
    w = pd.read_csv(b.HERE / "windows.csv")
    for c in b.CASES:
        subset = w[w.scenario == c]
        assert len(subset) == 57
        first = subset.iloc[0]
        orig = d[(d.scenario == c) & (d.book == "MR") & (d.date == first.end)]
        assert abs(first.gain - (orig.equity.item() / 1e6 - 1)) < 1e-8
        assert first.start == b.DAYS[0] and subset.iloc[-1].end == b.DAYS[-1]
        assert all(
            pd.Period(r.end, "M").ordinal - pd.Period(r.start, "M").ordinal == 23
            for r in subset.itertuples()
        )
    assert interval(pd.Series([5.0] * 80)) == [5.0, 5.0]
