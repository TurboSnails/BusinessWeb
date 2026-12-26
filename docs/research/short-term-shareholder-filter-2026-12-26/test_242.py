import json
from types import SimpleNamespace

import numpy as np
import pandas as pd
import pytest

from orders242 import COUNT, HERE, RULES, load, tag
from run242 import placebo


def sample(period, ann, n, shares=1000):
    p = pd.Timestamp(period)
    return SimpleNamespace(
        q=p.year * 4 + p.quarter, n=n, period=p, ann=pd.Timestamp(ann), shares=shares
    )


def pick(rows, day="2022-05-01"):
    return tag(SimpleNamespace(day=pd.Timestamp(day), code="x"), {"x": rows})


def test_exact_twenty_percent_and_rising():
    b = sample("2021-12-31", "2022-03-30", 100)
    for n, skip in [(119, False), (120, True), (121, True)]:
        assert pick([b, sample("2022-03-31", "2022-05-01", n)])["skip"] == skip


def test_late_report_cannot_veto():
    a = sample("2021-09-30", "2021-10-25", 100)
    b = sample("2021-12-31", "2022-03-30", 101)
    c = sample("2022-03-31", "2022-05-02", 130)
    assert pick([a, b]) == pick([a, b, c])
    assert pick([a, b, c], "2022-05-02")["skip"]


def test_delayed_older_period_does_not_replace_latest():
    a = sample("2021-12-31", "2022-04-30", 100)
    b = sample("2022-03-31", "2022-04-28", 125)
    assert (
        pick([b, a])["skip"] and pick([b, a], "2022-04-29")["reason"] == "no_previous"
    )


def test_no_crossing_quarter_gaps_or_capital_changes():
    a = sample("2021-09-30", "2021-10-25", 100)
    b = sample("2021-12-31", "2022-03-30", 101)
    c = sample("2022-03-31", "2022-04-28", 125, 2000)
    assert pick([a, c])["reason"] == "no_previous"
    assert pick([a, b, c])["reason"] == "capital"
    assert pick([a, b], "2022-08-15")["reason"] == "stale"
    assert not pick([])["skip"]


def test_same_denominator():
    a = pd.DataFrame(
        {
            "year": 2021,
            "day": pd.to_datetime(["2021-01-02", "2021-01-02", "2021-04-01"]),
            "net": [0.1, -0.3, -0.1],
            "code": ["1", "2", "3"],
            "skip": [True, False, False],
            "reason": ["ok", "ok", "absent"],
        }
    )
    a["delta"] = np.where(a.skip, -a.net, 0)
    q, values = placebo(a, 13, 500)
    np.testing.assert_allclose(np.unique(values), [-0.025, 0.075])
    assert q["p"] == 1


def test_recompute_asof_from_source():
    x = load()
    raw = pd.read_csv(
        COUNT / "counts.csv.gz",
        dtype={"security_code": str},
        parse_dates=["end_date", "hold_notice_date"],
    )
    z = raw[
        raw.end_date.dt.is_quarter_end
        & (raw.hold_notice_date >= raw.end_date)
        & (raw.holder_num > 0)
        & (raw.total_a_shares > 0)
    ]
    assert not z.duplicated(["security_code", "end_date"]).any()
    lookup = {
        c: {r.end_date: r for r in g.itertuples()}
        for c, g in z.groupby("security_code")
    }
    for r in x.itertuples():
        rows = lookup.get(r.code, {})
        dates = [d for d, w in rows.items() if w.hold_notice_date <= r.day]
        ok = False
        skip = False
        if dates:
            t = max(dates)
            prior = t - pd.offsets.QuarterEnd()
            assert t == r.period
            if (
                (r.day - t).days <= 180
                and prior in dates
                and rows[t].total_a_shares == rows[prior].total_a_shares
            ):
                ok = True
                skip = rows[t].holder_num * 100 >= 120 * rows[prior].holder_num
        assert (r.reason == "ok") == ok and r.skip == skip


def test_top_five_and_unobservable_stay():
    a = pd.read_csv(HERE / "roster.csv", dtype={"code": str}, parse_dates=["day"])
    z = load()
    orders = (
        a.sort_values(
            ["book", "day", "adv", "code"], ascending=[True, True, False, True]
        )
        .groupby(["book", "day"])
        .head(5)
    )
    assert list(orders[["book", "t", "j"]].itertuples(index=False)) == list(
        z[["book", "t", "j"]].itertuples(index=False)
    )
    assert not z.loc[z.reason != "ok", "skip"].any()
    assert (z.buy > z.day).all()


@pytest.mark.parametrize("k", RULES)
def test_account_and_veto(k):
    a = json.loads((HERE / "results.json").read_text())["books"][k]
    slots = load()
    veto = {
        (r.day.strftime("%F"), r.code)
        for r in slots[(slots.book == k) & slots.skip].itertuples()
    }
    fills = pd.read_csv(HERE / "fills.csv.gz", dtype={"code": str})
    paths = pd.read_csv(HERE / "paths.csv.gz")
    for mode, p in a["accounts"].items():
        for label in ["original", "filtered"]:
            v = fills[
                (fills.book == k) & (fills["mode"] == mode) & (fills.case == label)
            ]
            y = paths[
                (paths.book == k) & (paths["mode"] == mode) & (paths.case == label)
            ]
            assert len(v) == p[label]["counts"]["buys"]
            if label == "filtered":
                assert not veto.intersection(zip(v.day, v.code, strict=True))
            assert not (y.cash < 0).any()
            np.testing.assert_allclose(y.nav, y.cash + y.exposure)
            assert y.nav.iloc[-1] == pytest.approx(p[label]["end"])
            assert v.received.sum() - v.paid.sum() == pytest.approx(
                p[label]["end"] - 1e6
            )
            assert (y.nav / y.nav.cummax() - 1).min() == pytest.approx(p[label]["dd"])
        a0 = p["attribution"]
        assert p["gain"] == pytest.approx(
            a0["saved"] - a0["missed"] + a0["common"] + a0["other"]
        )


def test_news():
    a = pd.read_csv(HERE / "filings.csv", dtype={"code": str})
    b = pd.read_csv(HERE / "pages.csv", dtype={"code": str})
    assert len(a) == len(b) == 12 and (a.n == b.holders).all() and (a.id == b.id).all()
    assert a.sha256.str.len().eq(64).all()


def test_pairs():
    x = pd.read_csv(
        HERE / "pairs.csv.gz",
        dtype={"code": str, "control": str},
        parse_dates=["day", "date"],
    )
    assert (x.day - x.date).dt.days.abs().le(90).all() and (x.code != x.control).all()
    assert x.groupby(["book", "id"]).control.nunique().eq(3).all()
