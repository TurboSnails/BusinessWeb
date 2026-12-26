import json
import random

import numpy as np
import pandas as pd
import pytest

import reserve226 as p
from priority226 import blocks, run


def test_integer_limits_and_transition():
    assert p.cap_n(100.019, 105.019, "2022-07-28", "2022-07-29") == (105.019, "ok")
    assert p.cap_n(100.019, 105.020, "2022-07-28", "2022-07-29")[1] == "over"
    assert p.cap_n(100, 80.003, "2022-07-29", "2022-08-01") == (96.004, "ok")
    assert p.cap_n(100, 120, "2022-08-01", "2022-08-02")[1] == "limit"
    assert p.cap_n(100, None, "2022-08-01", "2022-08-02")[1] == "missing"


def bid(code="1", leg="N", reason="ok", ceiling=99000):
    return {"code": code, "leg": leg, "reason": reason, "ceiling": ceiling}


def statuses(rows, policy="B", busy=None, balance=100000):
    return [s for _, s, _, _ in p.reserve(rows, policy, 2, busy or {}, balance)]


def test_previous_failure_frees_same_code():
    rows = [bid(reason="over"), bid(leg="M")]
    assert statuses(rows, "A") == ["sent", "same_open"]
    assert statuses(rows) == ["prior", "sent"]


def test_no_post_open_reallocation():
    rows = [bid(), {**bid("2"), "buy": 100}]
    for policy in "ABC":
        assert statuses(rows, policy) == ["sent", "cash"]
    assert statuses(rows, "D") == ["oracle", "sent"]


def test_hold_handoff_and_exact_limit():
    rows = [bid("1"), bid("2"), bid("3"), bid("4", ceiling=98000)]
    assert statuses(rows, "C", {"1": 2, "2": 3}, 98000) == [
        "handoff",
        "held",
        "cash",
        "sent",
    ]
    assert statuses(rows, "C", balance=197000) == ["sent", "cash", "cash", "sent"]


@pytest.fixture(scope="module")
def dataset():
    days, rates = p.rate_data()
    ds = [d for d in days if d >= p.ACCOUNT]
    return ds, rates, p.prepare(ds, p.source(), 15)


def test_source_and_archived_outcomes(dataset):
    ds, rates, groups = dataset
    f, h = p.replay(ds, rates, groups, "A")
    base = pd.read_csv(p.X / "orders.csv.gz", dtype={"code": str}).query(
        "book=='all_15_NM'"
    )
    assert len(f) == 1268 and len(h) == 1612
    assert (f.reason != "ok").sum() == 106
    for col in ("leg", "code", "entry", "status"):
        assert f[col].tolist() == base[col].tolist()
    np.testing.assert_allclose(f.pnl, base.pnl, atol=1e-6, rtol=0)


@pytest.mark.parametrize("policy", list("ABC"))
def test_randomized_heap_matches_daily(dataset, policy):
    ds, rates, groups = dataset
    rng = random.Random(226)
    for _ in range(4):
        shuffled = {}
        for i, batch in sorted(groups.items()):
            keys = list(dict.fromkeys(r["code"] for r in batch))
            rng.shuffle(keys)
            shuffled[i] = sorted(batch, key=lambda r: keys.index(r["code"]))
        f, h = p.replay(ds, rates, shuffled, policy)
        assert run(blocks(shuffled), policy) == pytest.approx(f.pnl.sum(), abs=1e-6)
        assert h.free.min() >= 0


def test_all_cash_conservation():
    f = pd.read_csv(p.ROOT / "orders.csv.gz", low_memory=False)
    d = pd.read_csv(p.ROOT / "daily.csv.gz")
    results = json.loads((p.ROOT / "results.json").read_text())
    for name, z in d.groupby("book"):
        rows = f[f.book == name]
        yesterday = z.cash.shift().fillna(1e6).set_axis(z.day)
        reserved = rows.groupby("entry").reserved.sum()
        assert (yesterday.loc[reserved.index] - reserved).min() >= -1e-6
        costs = rows.groupby("entry").paid.sum().reindex(z.day, fill_value=0)
        sale = (
            rows.assign(receipt=rows.paid + rows.pnl)
            .groupby("end")
            .receipt.sum()
            .reindex(z.day, fill_value=0)
        )
        np.testing.assert_allclose(yesterday - costs, z.free, rtol=0, atol=1e-6)
        np.testing.assert_allclose(yesterday - costs + sale, z.cash, rtol=0, atol=1e-6)
        assert sum(results[name]["annual"].values()) == pytest.approx(
            rows.pnl.sum() + z.income.sum(), abs=1e-5
        )


def test_priority_paths():
    s = json.loads((p.ROOT / "results.json").read_text())
    rank = json.loads((p.ROOT / "priority.json").read_text())
    df = pd.read_csv(p.ROOT / "paths.csv.gz")
    assert len(df) == 9999
    for k in "ABC":
        assert rank[k]["reference"] == pytest.approx(s["all_15_" + k]["cb"], abs=1e-5)
    for a, b in ("BA", "CB", "CA"):
        np.testing.assert_allclose(df[a] - df[b], df[a + b], rtol=0, atol=1e-6)
