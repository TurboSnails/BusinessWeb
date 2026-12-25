import math
from statistics import mean

import numpy as np
import pandas as pd
import pytest

from source216 import HERE, key, read
from study216 import RULES, base, build, hits

REFS = base.REFS
E = pd.read_csv(HERE / "events.csv.gz", dtype={"code": str})
R = read(HERE / "results.json")
A = read(HERE / "audit.json")
RAW = read(HERE / "disclosures.json.gz")


def test_no_later_sale():
    row = {
        "code": "002555",
        "trade": "2020-12-24",
        "notice": "2020-12-25",
        "qty": 500,
        "price": 21,
        "direct": True,
    }
    late = dict(row, qty=-500, notice="2020-12-26")
    missing = dict(row, qty=-100, notice=None)
    assert build([row, late, missing], {}).iloc[0].sold == 0
    z = build([row, dict(row, qty=-500), late, missing], {}).iloc[0]
    assert z.sold == 500 and z.equal and z.lines == 1


def test_match():
    assert key("k", "d", "甲", -21545033, 25.83) == key(
        "k", "d", "甲", -21545000, 25.83
    )
    assert key("k", "d", "甲", 5000, 1) != key("k", "d", "甲", -5000, 1)
    assert (
        hits(
            [(10.005, 1050), (10, 949), (9.994, 1000), (10, 950)],
            {"price": 10, "qty": 1000},
        )
        == 2
    )


def test_population():
    assert all(
        set(r) == {"code", "notice", "qty", "price", "direct", "multiple", "trade"}
        for r in RAW
    )
    assert len(RAW) == 13837 and sum(r["qty"] > 0 for r in RAW) == 916
    assert sum(R["audit"]["tickets"].values()) == 826
    assert (
        len(E) == 475
        and E.code.nunique() == 177
        and not E.duplicated(["code", "buy"]).any()
    )
    assert (E.I ^ E.R).all() and (E.U ^ E.M).all() and E.B.all()
    assert (
        (E.trade <= E.date).all()
        and (E.date < E.buy).all()
        and E.date.max() <= "2023-08-11"
    )
    assert R["last"] == "2023-09-28"


def test_sources():
    groups = {}
    for r in RAW:
        if r["notice"]:
            groups.setdefault((r["code"], r["trade"], r["notice"]), []).append(r)
    for e in E.itertuples():
        rows = groups[e.code, e.trade, e.date]
        b = [r for r in rows if r["qty"] > 0]
        assert e.qty == sum(r["qty"] for r in b)
        assert e.I == any(r["direct"] for r in b)
        assert e.M == any(r["qty"] < 0 for r in rows)
        assert e.equal == (sum(r["qty"] for r in rows) == 0)
        assert e.block == pytest.approx(sum(r["price"] * r["qty"] for r in b) / e.qty)


def test_price():
    a = E[E.same_factor]
    assert np.allclose(a.raw_open / a.block - 1, a.paid_more, atol=1e-6)
    b = E[E.status == 0]
    assert len(b) == 474 and E.from_block.count() == 474
    assert np.allclose((1 + b.gross) * (1 + b.paid_more) - 1, b.from_block)
    assert np.allclose(E.block / E.market - 1, E.premium)
    assert b.groupby("buy").from_block.mean().mean() == pytest.approx(
        A["groups"]["B"]["original"]
    )


def test_independent_pattern():
    cal = pd.read_csv(HERE / "curves.csv.gz").query("rule=='B'").date.tolist()
    q = pd.read_parquet(
        base.store.market_dir("cn") / "prices.parquet",
        columns=["code", "date", "open", "close", "volume", "is_suspended"],
        filters=[
            ("date", ">=", pd.Timestamp(cal[0])),
            ("date", "<", pd.Timestamp("2023-10-01")),
            ("code", "in", E.code.unique().tolist()),
        ],
    )
    q = q[
        (q.volume > 0)
        & (q.open > 0)
        & (q.close > 0)
        & ~q.is_suspended.fillna(True).astype(bool)
    ]
    tape = {
        (r.code, str(r.date.date())): (r.volume, r.close - r.open)
        for r in q.itertuples()
    }
    for e in E.itertuples():
        i = cal.index(e.buy)
        assert cal[i - 1] == e.day and i - cal.index(e.trade) == e.gap_days
        assert tape[e.code, e.buy][1] is not None
        for t, valid, signal in [(i, e.fullV, e.V), (i - 1, e.prior_valid, e.priorV)]:
            x = [tape.get((e.code, d)) for d in cal[t - 11 : t]]
            assert valid == (None not in x)
            if not valid:
                assert not signal
                continue
            up = [(v, x[j][0]) for j, (v, s) in enumerate(x[1:]) if s > 0]
            down = [(v, x[j][0]) for j, (v, s) in enumerate(x[1:]) if s < 0]
            expected = (
                min(len(up), len(down)) >= 3
                and sum(a > b for a, b in up) * 3 >= 2 * len(up)
                and sum(a < b for a, b in down) * 3 >= 2 * len(down)
                and 10 * sum(a for a, _ in up) * len(down)
                >= 13 * sum(a for a, _ in down) * len(up)
            )
            assert signal == expected


def test_overlap():
    assert A["common"] == 6 and A["top3_common"] == [
        {"code": "002555", "buy": "2020-12-28"}
    ]
    x = E[E.V]
    assert len(x) == 40 and x.equal.sum() == 18 and (x.sold > x.qty).sum() == 1
    assert x.groupby("buy").net.mean().sort_values().iloc[:-3].mean() == pytest.approx(
        A["groups"]["V"]["drop3"]
    )
    assert (~x.overlap).sum() == 31


@pytest.mark.parametrize("k", list(RULES))
def test_ledger(k):
    y = E[E[k]].dropna(subset=REFS)
    r = R["tests"][k]
    assert len(y) == r["matched"]
    assert len(set(y.day)) == r["dates"]
    for field in ["gross", "net", *REFS]:
        daily = {}
        for d, v in zip(y.buy, y[field], strict=True):
            daily.setdefault(d, []).append(v)
        expect = r[field] if field not in REFS else r[field]["mean"]
        assert mean(mean(x) for x in daily.values()) == pytest.approx(expect)
    assert r["holm"] == 1 and not r["watch"]
    book = pd.read_csv(HERE / "orders.csv.gz")
    orders = book[book.rule == k]
    assert orders.pnl.sum() == pytest.approx(r["account"]["net_profit"], abs=1e-5)
    assert len(orders) == r["account"]["counts"]["buys"]
    assert (orders.buy < orders.sell).all() and (
        orders.raw_open <= orders.budgeted_limit
    ).all()
    curves = pd.read_csv(HERE / "curves.csv.gz")
    c = curves[curves.rule == k]
    assert c.date.max() == R["last"] and c.date.min().startswith("2010")
    assert math.isclose(c.nav.iloc[-1], r["account"]["nav"])
    assert (c.nav / c.nav.cummax() - 1).min() == pytest.approx(r["account"]["maxdd"])


def test_three_best_days_and_overlapping_entries():
    z = E[E.V]
    top = z.groupby("buy").net.mean().nlargest(3).index
    b = z[z.buy.isin(top)]
    assert len(b) == 3 and b.equal.all() and b.code.nunique() == 2
    orders = pd.read_csv(HERE / "orders.csv.gz", dtype={"code": str})
    o = orders[(orders.code == "002555") & (orders.rule == "B")]
    assert set(o.buy) & set(top) == {"2020-12-22"}
    assert o[o.buy == "2020-12-22"].sell.item() > "2020-12-28"
