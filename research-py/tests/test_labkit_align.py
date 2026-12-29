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
