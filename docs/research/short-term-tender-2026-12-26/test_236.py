import json

import numpy as np
import pytest

from replay236 import docs
from run236 import HERE, REFS, RULES, allocation, size_order, table, tender_cash


def test_coverage():
    t = docs()
    assert (t.effective == 0).sum() == 2
    assert t.expiry.isna().sum() == 1
    assert t.revision.notna().sum() == 3
    assert t.scope.value_counts().to_dict() == {"partial": 53, "full": 34}


def test_failed_offer_and_partial():
    assert allocation("partial", 0, 37800000, 6101, 1300) == 0
    assert allocation("full", 0, None, None, 1300) == 0
    assert allocation("full", 1, None, None, 1300) == 1300
    assert allocation("partial", 1, 30000000, 121713764, 1300) == 320
    assert allocation("partial", 1, 100, 30, 900) == 900
    with pytest.raises(AssertionError):
        allocation("partial", 1, 100, 0, 900)


def test_reserve():
    assert size_order(15.0, 10, 10.50, 0, "600000", True) == (1800, 10.5)
    assert size_order(7.14, 7, 7.13, 0.001, "002408", True) == (0, 7.13)
    assert size_order(20, 10, 9, 0, "600000", False)[0] == 0
    assert size_order(240, 180, 180, 0, "688001", True)[0] == 0


def test_cash_fees():
    assert tender_cash(0, 100, False) == 0
    assert tender_cash(1, 10, False) == 5
    assert tender_cash(1000, 10, False) == 9980
    assert tender_cash(1000, 10, True) == 9950


def test_pair():
    instructions = table("instructions.csv.gz")
    assert not set(instructions.columns) & {
        "accepted",
        "release",
        "result_id",
        "effective",
        "tendered_partial",
    }
    x = table("settled.csv.gz")
    keys = ["id", "scenario"]
    assert len(x) == 2 * len(instructions) == 150
    for rule in "NT":
        trades = x[x.rule == rule]
        assert trades[keys].reset_index(drop=True).equals(instructions[keys])
        np.testing.assert_allclose(trades.paid, instructions.paid)
        assert (trades.sell >= trades.i + 10).all()
        np.testing.assert_allclose(
            trades.market + trades.tender_cash - trades.paid, trades.pnl, atol=1e-8
        )
        assert (trades[trades.qty == 0].net == 0).all()
    assert (x[x.rule == "T"].release < x[x.rule == "T"].exit).all()
    assert (x[x.rule == "N"].accepted == 0).all()


def test_book_and_statistics():
    results = json.loads((HERE / "results.json").read_text())["tests"]
    assert set(results) == set(RULES)
    curves = table("curves.csv.gz")
    e = table("events.csv.gz")
    x = table("settled.csv.gz")
    for k, r in results.items():
        z = e[e.rule == k]
        assert not r["watch"] and r["holm"] >= r["p"]
        assert r["dates"] == z.day.nunique()
        assert r["net"] == pytest.approx(z.groupby("day").net.mean().mean())
        for delay, mode in enumerate(["main", "late"]):
            account = r["late_account" if delay else "account"]
            c = curves[(curves.rule == k) & (curves.delay == delay)]
            assert not account["end_positions"]
            assert c.nav.iloc[-1] == pytest.approx(account["nav"])
            if k in "NT":
                assert account["net_profit"] == pytest.approx(
                    x[(x.rule == k) & (x.scenario == mode)].pnl.sum()
                )


def test_same_controls():
    e = table("events.csv.gz")
    for ref in REFS:
        for name, col in [("", "net"), ("_late", "late_net"), ("_double", "stress")]:
            v = e.assign(control=e[col] - e[ref + name]).pivot(
                index="id", columns="rule", values="control"
            )
            np.testing.assert_allclose(v.N, v["T"], atol=1e-10, equal_nan=True)


def test_invalid_tape_not_counted_as_absence():
    r = json.loads((HERE / "results.json").read_text())["tests"]["R"]
    assert r["pattern_days"] == 0 and r["p2"] is None and r["peer"] is None


def test_attribution():
    a = table("diagnostics.csv")
    x = table("settled.csv.gz")
    z = x[(x.rule == "T") & (x.scenario == "main") & (x.qty > 0)].merge(
        a, on="id", validate="one_to_one"
    )
    assert len(z) == 24 and z.full.sum() == 7
    np.testing.assert_allclose(z.tender_pnl + z.residual_pnl, z.pnl, atol=1e-7)
    assert (z.own_qty <= z.accepted).all()
    assert (z.later_exit >= z.exit).all()
