import json
from types import SimpleNamespace

import numpy as np
import pandas as pd
import pytest

from mechanism241 import interval, match
from panel241 import HERE, RULES, cohort, pair, pattern, read


def sample():
    m = SimpleNamespace(days=pd.bdate_range("2019-01-01", periods=130))

    def row(s, lag, n, shares=10000, code="123456"):
        return {
            "code": code,
            "j": 0,
            "n": n,
            "shares": shares,
            "s": s,
            "t": s + 5,
            "end": m.days[s],
            "ann": m.days[s + lag],
            "day": m.days[s + 5],
        }

    return m, row


def test_later_baseline_does_not_change_original_batch():
    m, row = sample()
    a = pd.DataFrame([row(80, 5, 120), row(69, 17, 110), row(66, 17, 150)])
    visible = pair(m, a, True)[0].iloc[-1]
    eventual = pair(m, a, False)[0].iloc[-1]
    assert visible.b == 66 and eventual.b == 69
    assert visible.growth == pytest.approx(-0.2)
    assert eventual.growth == pytest.approx(120 / 110 - 1)
    pd.testing.assert_frame_equal(
        pair(m, a, True)[0], pair(m, a.drop(index=1), True)[0]
    )


def test_late_end_is_diagnostic_only():
    m, row = sample()
    a = pd.DataFrame([row(80, 6, 120), row(70, 1, 150)])
    assert pair(m, a, True)[0].empty and len(pair(m, a, False)[0]) == 1


def test_no_fallback_after_capital_change():
    m, row = sample()
    a = pd.DataFrame([row(80, 2, 120), row(70, 1, 110, 8000), row(67, 1, 130)])
    assert pair(m, a, True)[0].empty


def test_date_boundaries():
    m, row = sample()
    for delta in [9, 10, 16, 17]:
        a = pd.DataFrame([row(80, 0, 120), row(80 - delta, 1, 150)])
        assert len(pair(m, a, True)[0]) == int(10 <= delta <= 16)


def test_quarter_exclusion():
    m, row = sample()
    k = m.days.get_loc(pd.Timestamp("2019-03-29"))
    a = pd.DataFrame([row(k, 2, 120), row(k - 11, 1, 150)])
    a.loc[0, "end"] = pd.Timestamp("2019-03-31")
    assert pair(m, a, True)[0].empty and len(pair(m, a, False)[0]) == 1


def batch():
    return pd.DataFrame(
        {
            "code": [str(i).zfill(6) for i in range(20)],
            "ret": 0.03,
            "growth": np.arange(20) / 100,
            "s_p2": True,
            "span": 11,
        }
    )


def test_stable_ranks_exclude_self_and_high_codes():
    x = batch()
    a = cohort(x)
    pd.testing.assert_frame_equal(a, cohort(x.iloc[::-1]))
    assert a.expected[0] == pytest.approx(np.median(np.log1p(np.arange(1, 11) / 100)))
    assert a.expected[19] == pytest.approx(np.median(np.log1p(np.arange(10) / 100)))
    assert (a.sel_C == a.sel_L).all() and not a.sel_W.any()
    assert a.sel_P.sum() == a.sel_Q.sum() == 5


def test_do_not_force_equal_scores_into_tail():
    a = cohort(batch().assign(growth=0.07))
    assert (a["rank"] == 0.5).all() and not (a.sel_C | a.sel_F).any()


def test_pattern_zero_doji_and_volume():
    c = np.ones((65, 1))
    m = SimpleNamespace(c=c, group=np.zeros_like(c))
    q = np.array([64])
    v = c.copy()
    s = c.copy()
    s[-10::2] = -1
    v[-9::2] = 1.3e3
    v[-10::2] = 1000
    v[-11] = 1200
    assert pattern(m, v, s, q, np.array([0]))[0][0]
    v[-1] = 1299
    assert not pattern(m, v, s, q, np.array([0]))[0][0]
    s[-10:-4] = 0
    assert not pattern(m, v, s, q, np.array([0]))[1][0]


def test_match_same_clock_and_all_calipers():
    z = pd.DataFrame(
        {
            "code": list("abcdefg"),
            "s_mixed": True,
            "b": [10] * 6 + [11],
            "s": 22,
            "s_p2": [True] + [False] * 6,
            "s_size": [2, 1, 3, 0, 2, 2, 2],
            "s_up": [4, 3, 5, 4, 4, 6, 4],
            "s_r10": [0, 0.02, -0.02, 0, 0.021, 0, 0],
            "decline": [1, 1, 0, 1, 1, 1, 1],
        }
    )
    a = match(z, "s").iloc[0]
    assert a.peers == 2 and a.control == 0.5 and a.difference == 0.5


def test_calendar_weights_and_empty_days():
    x = np.zeros(65)
    w = x.copy()
    x[[0, 64]] = 1, -2
    w[[0, 64]] = 1, 2
    mu, se = interval(x, w)
    assert mu == pytest.approx(-1 / 3)
    assert se == pytest.approx(np.sqrt(2) * 4 / 9)


@pytest.mark.skipif(
    not (HERE / "results.json").exists(), reason="requires completed run"
)
def test_rebuild_dates_groups_and_nav():
    a = read("events")
    d = json.loads((HERE / "results.json").read_text())["tests"]
    orders = read("orders")
    assert not a.duplicated(["code", "day"]).any()
    assert ((a.buy > a.day) & (a.ann <= a.day) & (a.b_ann <= a.day)).all()
    for k in RULES:
        t = d[k]
        y = a[a["sel_" + k]].dropna(subset=["style", "industry", "tape"])
        assert len(y) == t["matched"]
        assert y.groupby("day").net.mean().mean() == pytest.approx(t["net"])
        for lag, name in enumerate(["account", "late_account"]):
            v = orders[(orders.rule == k) & (orders.delay == lag)]
            assert not t[name]["end_positions"]
            assert len(v) == t[name]["counts"]["buys"]
            assert v.pnl.sum() == pytest.approx(t[name]["net_profit"])


def test_different_codes_or_missing_base_never_match():
    m, row = sample()
    a = pd.DataFrame([row(80, 2, 120), row(70, 1, 110, code="654321")])
    assert pair(m, a, True)[0].empty


def test_final_verification_by_point_in_time_snapshot():
    import panel241
    from panel241 import END

    if not (HERE / "source.json").exists():
        pytest.skip("requires downloaded snapshot")
    source = json.loads((HERE / "source.json").read_text())
    raw = pd.read_csv(
        HERE / "counts.csv.gz",
        dtype={"security_code": str},
        parse_dates=["end_date", "hold_notice_date"],
    )
    assert source["n"] == len(raw) == 270464 and len(source["pages"]) == 541
    assert not raw.duplicated(["security_code", "end_date"]).any()
    assert max(raw.end_date.max(), raw.hold_notice_date.max()) <= END < panel241.lib.CUT
    if not (HERE / "batches.csv.gz").exists():
        pytest.skip("requires trading clocks")
    all_rows = raw.set_index(["security_code", "end_date"])
    z = read("batches")
    for prefix in ("", "b_"):
        keys = pd.MultiIndex.from_arrays([z.code, pd.to_datetime(z[prefix + "end"])])
        seen = all_rows.reindex(keys)
        np.testing.assert_array_equal(seen.holder_num, z[prefix + "n"])
        np.testing.assert_array_equal(seen.total_a_shares, z.shares)
        np.testing.assert_array_equal(
            seen.hold_notice_date.to_numpy(),
            pd.to_datetime(z[prefix + "ann"]).to_numpy(),
        )
        assert (z[prefix + "ann"] <= z.day).all()
    assert (z.batch == z.groupby("day").code.transform("size")).all()
    assert (z.batch >= 20).all() and z.span.between(10, 16).all()
    assert not pd.to_datetime(z.end).dt.is_quarter_end.any()
    assert (z.sel_W.astype(int) + z.sel_L.astype(int) == z.sel_C.astype(int)).all()
    assert not (z.sel_C & z.sel_F).any()
    assert ((z.sel_C & z.s_p2) == z.sel_P).all() and (
        (z.sel_F & z.s_p2) == z.sel_Q
    ).all()
