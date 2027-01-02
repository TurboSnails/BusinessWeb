import pandas as pd
import pytest

from labkit import align
from labkit.errors import CalendarUnknown, LabError

T = pd.Timestamp
CAL = pd.DatetimeIndex(["2021-04-28", "2021-04-29", "2021-04-30", "2021-05-06"])
CLOSE = pd.Timedelta(15, unit="h")


def sessions(*known, **kw):
    return list(align.next_session(pd.Series([T(k) for k in known]), CAL, close_time=CLOSE, **kw))


def test_next_session():
    assert sessions("2021-04-28") == [T("2021-04-29")]                          # 只有日期 → 下一交易日
    assert sessions("2021-04-28", date_only="same") == [T("2021-04-28")]
    assert sessions("2021-04-28 09:00") == [T("2021-04-28")]
    assert sessions("2021-04-28 15:00", "2021-04-28 18:30") == [T("2021-04-29")] * 2
    assert sessions("2021-05-01", "2021-05-02 09:00") == [T("2021-05-06")] * 2   # 假日


def test_next_session_errors():
    with pytest.raises(CalendarUnknown, match="2021-05-06"):
        sessions("2021-05-06")
    with pytest.raises(LabError, match="空值"):
        align.next_session(pd.Series([pd.NaT]), CAL, close_time=CLOSE)
    with pytest.raises(LabError, match="时区"):
        align.next_session(pd.Series([T("2021-04-28", tz="UTC")]), CAL, close_time=CLOSE)


def test_available_at_is_visible_at_that_close_and_not_date_only():
    got = align.available_at(pd.Series([T("2021-04-28")], index=[7]), CAL, close_time=CLOSE)
    assert got.index.tolist() == [7]
    assert T("2021-04-29") < got[7] < T("2021-04-29") + CLOSE                    # 非零点，视图不会再顺延一天


def test_asof_join_is_strict_backward_and_keeps_order():
    left = pd.DataFrame({"t": [T("2021-04-30"), T("2021-04-28")], "code": ["a", "a"]}, index=[5, 3])
    right = pd.DataFrame({"known": [T("2021-04-28"), T("2021-04-30")], "code": ["a", "a"], "v": [1.0, 2.0]})
    kw = dict(on="t", right_on="known", by=["code"])
    got = align.asof_join(left, right, **kw)
    assert got.index.tolist() == [5, 3]
    assert got["v"].iloc[0] == 1.0 and pd.isna(got["v"].iloc[1])                  # 同一时刻不算已知
    assert got["known"].iloc[0] == T("2021-04-28")
    assert align.asof_join(left, right, allow_exact=True, **kw)["v"].tolist() == [2.0, 1.0]
    assert pd.isna(align.asof_join(left, right, tolerance=pd.Timedelta(1, unit="D"), **kw)["v"].iloc[0])


def test_asof_join_rejects_ambiguity():
    left = pd.DataFrame({"t": [T("2021-04-30")]})
    dup = pd.DataFrame({"known": [T("2021-04-28")] * 2, "v": [1, 2]})
    with pytest.raises(LabError, match="重复"):
        align.asof_join(left, dup, on="t", right_on="known")
    with pytest.raises(LabError, match="同名"):
        align.asof_join(left, pd.DataFrame({"t": [T("2021-04-28")], "v": [1]}), on="t", right_on="t")
    with pytest.raises(LabError, match="空值"):
        align.asof_join(left, pd.DataFrame({"known": [pd.NaT], "v": [1]}), on="t", right_on="known")


def test_forward_label_is_prefixed():
    px = pd.DataFrame({"a": [1.0, 2.0, 3.0]}, index=CAL[:3])
    got = align.forward_label(px, bars=1)
    assert list(got.columns) == ["fwd_a"] and got["fwd_a"].iloc[0] == 1.0 and pd.isna(got["fwd_a"].iloc[-1])
    with pytest.raises(LabError):
        align.forward_label(px, bars=0)


def test_intraday_release_is_not_backdated_to_the_start_of_its_session():
    stamps = pd.Series([T("2021-04-28 14:59"), T("2021-04-28 15:00"), T("2021-04-28")], index=[9, 1, 7])
    got = align.available_at(stamps, CAL, close_time=CLOSE)
    assert got.index.equals(stamps.index)
    assert got.iloc[0] == stamps.iloc[0]
    assert list(got.iloc[1:]) == [T("2021-04-29 00:01")] * 2
    before = pd.DataFrame({"t": [T("2021-04-28 10:00")]})
    joined = align.asof_join(before, got.iloc[:1].to_frame("known"), on="t", right_on="known")
    assert pd.isna(joined.iloc[0]["known"])


@pytest.mark.parametrize("bad", ["2021-03-14 02:30", "2021-11-07 01:30"])
def test_cross_market_rejects_ambiguous_or_missing_wall_times(bad):
    with pytest.raises(LabError, match="夏令时"):
        align.market_time(pd.Series([T(bad)]), source_tz="America/New_York", market_tz="Asia/Shanghai")


def test_cross_market_release_time_with_dst_and_date_only():
    source = pd.Series([T("2021-01-15 16:15"), T("2021-07-15 16:15"), T("2021-07-15")], name="known", index=[2, 3, 4])
    converted = align.market_time(source, source_tz="America/New_York", market_tz="Asia/Shanghai")
    assert converted.index.equals(source.index) and converted.name == "known"
    assert list(converted) == [T("2021-01-16 05:15"), T("2021-07-16 04:15"), T("2021-07-16 12:00")]
    assert converted.dt.tz is None
    # 月末最后一条历史汇率在窗口以后发布，日历不得凭空补一个交易日。
    late = align.market_time(pd.Series([T("2026-11-30 16:15")]), source_tz="America/New_York", market_tz="Asia/Shanghai")
    with pytest.raises(CalendarUnknown):
        align.available_at(late, pd.DatetimeIndex(["2026-11-27"]), close_time=CLOSE)


def test_early_close_and_unsettled_cash_both_constrain_the_first_eligible_session():
    dates = pd.DatetimeIndex(["2021-11-24", "2021-11-26", "2021-11-29", "2021-11-30"])
    cutoff = pd.Series(pd.to_timedelta([16, 13, 16, 16], unit="h"), index=dates)
    release = pd.Series([T("2021-11-26 12:59"), T("2021-11-26 13:00"), T("2021-11-26 14:00")])
    assert list(align.next_session(release, dates, close_time=cutoff)) == [dates[1], dates[2], dates[2]]
    funds = pd.Series([T("2021-11-26 13:01"), T("2021-11-29 16:00"), T("2021-11-26 09:00")])
    assert list(align.next_session(release, dates, close_time=cutoff, funds_at=funds)) == [dates[2], dates[3], dates[2]]
    with pytest.raises(LabError, match="空值"):
        align.next_session(release, dates, close_time=cutoff, funds_at=funds.mask(funds.index == 0))
    with pytest.raises(LabError, match="索引"):
        align.next_session(release, dates, close_time=cutoff, funds_at=funds.iloc[::-1])
    with pytest.raises(LabError, match="收盘"):
        align.next_session(release, dates, close_time=cutoff.drop(dates[1]))


@pytest.mark.parametrize("cal", [CAL[:0], CAL[::-1], CAL.insert(0, CAL[0]), CAL.tz_localize("UTC"), CAL + CLOSE])
def test_unusable_session_calendar_is_not_silently_sorted_or_assumed(cal):
    with pytest.raises(LabError, match="日历"):
        align.next_session(pd.Series([T("2021-04-28")]), cal, close_time=CLOSE)


def test_bad_date_policy_and_missing_cutoff_fail_closed():
    dates = pd.Series([T("2021-04-28")])
    with pytest.raises(LabError, match="date_only"):
        align.next_session(dates, CAL, close_time=CLOSE, date_only="typo")
    for delta in [pd.NaT, pd.Timedelta(24, unit="h"), pd.Timedelta(0)]:
        with pytest.raises(LabError, match="收盘"):
            align.next_session(dates, CAL, close_time=delta)


def test_date_only_cash_cannot_be_spent_using_same_day_news_override():
    news = pd.Series([T("2021-04-28")])
    same = {"close_time": CLOSE, "date_only": "same"}
    assert align.next_session(news, CAL, **same).iloc[0] == CAL[0]
    assert align.next_session(news, CAL, funds_at=news, **same).iloc[0] == CAL[1]


def test_intraday_precision_and_early_closing_feature_visibility():
    stamps = pd.Series([T("2021-04-28 00:00:15"), T("2021-04-28 13:00")], index=[1, 9])
    close = pd.Series(pd.to_timedelta([13, 15, 15, 15], unit="h"), index=CAL)
    result = align.available_at(stamps, CAL, close_time=close)
    assert list(result) == [stamps.iloc[0], T("2021-04-29 00:01")]
