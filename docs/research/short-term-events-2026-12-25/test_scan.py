import numpy as np
import pandas as pd
import pytest
from scan import Market, holm, peer_mean, report_features


def history():
    dates = pd.date_range("2015-03-31", periods=14, freq="QE")
    f = pd.DataFrame(dict(code="000001", item="net_income_parent", report_period=dates,
                          avail_date=dates+pd.Timedelta(days=22), announce_date=dates+pd.Timedelta(days=21),
                          version=1, is_restated=False, doc_type="periodic", announce_rule="declared"))
    f["value"] = pd.Series(np.arange(14.)**2).groupby(dates.year).cumsum()
    return f


def test_quarters_and_future_revision():
    f = history()
    a = report_features(f)
    assert a.iloc[-1].single == 169
    assert a.iloc[-1].score == pytest.approx((169-81)/np.std(np.arange(32, 89, 8), ddof=1))
    changed = f.iloc[[7]].assign(avail_date=pd.Timestamp("2020-01-01"), value=-1e8, version=2)
    pd.testing.assert_frame_equal(a, report_features(pd.concat([f, changed])))
    late = f.copy()
    late.loc[12, "avail_date"] = pd.Timestamp("2020-01-01")
    assert np.isnan(report_features(late).iloc[-1].score)


def test_missing_quarter_and_supplement():
    f = history()
    cfo = f.assign(item="cfo", avail_date=f.avail_date + pd.Timedelta(days=1))
    assert report_features(pd.concat([f, cfo])).cash.isna().all()
    assert np.isnan(report_features(f.drop(index=12)).iloc[-1].score)
    assert report_features(f.assign(announce_date=f.avail_date)).empty


def test_control_and_holm():
    v = peer_mean(np.array([1, 1, 1, 3]), np.array([1., 0., 2., 8.]), minimum=2)
    np.testing.assert_allclose(v, [1., 1.5, .5, np.nan])
    assert holm(dict(a=.04, b=.01, c=.015)) == pytest.approx(dict(a=.04, b=.03, c=.03))


def test_entry_no_fill_delay_and_stuck():
    m = Market.__new__(Market)
    m.days = pd.bdate_range("2020-01-01", periods=40)
    m.last = 39
    m.buy = np.ones((40, 3), bool)
    m.buy[2, 0] = False
    m.next_sell = np.full((40, 3), 40)
    m.next_sell[12, 1] = 14
    m.o = np.full((40, 3), 10.)
    m.o[14, 1] = 11
    m.close_ff = np.full_like(m.o, 9.)
    m.rb = m.rs = np.full(40, .001)
    m.slip = np.full_like(m.o, .002)
    g, n, s, status = m.legs(1, np.arange(3), 12)
    np.testing.assert_array_equal(status, [1, 0, 2])
    np.testing.assert_allclose(g, [0., .1, -.1])
    assert n[0] == 0 and n[1] == pytest.approx(1.1*.997/1.003-1) and s[1] < n[1]


def test_fee_and_lot_constraints():
    from account import fee, lots
    assert fee(10000, .00026) == pytest.approx(5.10)
    assert fee(30000, .00126) == pytest.approx(37.8)
    assert lots(10000, 85, "688001") == 0
    assert lots(10000, 85, "600001") == 100
    assert lots(10000, 40, "688001") == 200


def test_frozen_results_and_diagnostics():
    from register import entries
    out = list(entries())
    assert len(out) == len({k for k, *_ in out}) == 18
    for _, mode, r, _ in out:
        if mode == "screen":
            assert r["signals"] >= r["n"] >= r["days"] > 0
            assert r["holm"] >= max(r[p]["p_boot"] for p in ("size", "sector"))
            assert not r["candidate"]
            assert r["gross"] >= r["net"]
        elif "counts" in r:
            assert r["end_positions"] == 0
            assert np.prod([1+x for x in r["by_year"].values()]) == pytest.approx(r["nav"]/1e6)


def test_conflicting_public_reports_are_not_cherry_picked():
    from check_source import compare
    r = pd.DataFrame(dict(SECURITY_CODE=["a","a","b"], PARENT_NETPROFIT=[1.,2.,3.],
                          NOTICE_DATE=["2023-01-01"]*3, UPDATE_DATE=["2023-01-02"]*3))
    f = pd.DataFrame(dict(code=["a","b"],value=[1.,3.],announce_date=pd.to_datetime(["2023-01-01"]*2)))
    stats = compare(r,f)
    assert stats["conflicts"] == 1 and stats["matched"] == stats["both"] == 1
