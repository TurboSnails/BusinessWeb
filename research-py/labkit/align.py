"""时点对齐：公告什么时候算可知，表与表怎么向后连接。

时间一律是行情所在市场的当地时间、不带时区（见 types.py）。
"""

from __future__ import annotations

from typing import Literal

import pandas as pd

from .errors import CalendarUnknown, LabError


def _times(values: pd.Series, label: str) -> pd.Series:
    if not pd.api.types.is_datetime64_any_dtype(values):
        raise LabError(f"{label} 须先转成时间类型（pd.to_datetime）")
    if getattr(values.dt, "tz", None) is not None:
        raise LabError(f"{label} 带时区；先换成行情所在市场的当地时间，再去掉时区")
    if values.isna().any():
        raise LabError(f"{label} 有 {int(values.isna().sum())} 个空值；补上日期或先删掉这些行")
    return values


def next_session(known_at: pd.Series, calendar: pd.DatetimeIndex, *, close_time: pd.Timedelta,
                 date_only: Literal["next", "same"] = "next") -> pd.Series:
    """这条消息最早在哪个交易日的收盘时能用。返回交易日（零点），索引不变。

    零点时间戳当作「只有日期」：默认算下一交易日；date_only="same" 只在确知当天收盘前公布时用。
    收盘那一刻及以后公布的算下一交易日。close_time 必填：各市场收盘不同，猜错就是前视。
    """
    known = _times(known_at, "known_at")
    day = known.dt.normalize()
    clock = known - day
    late = clock >= close_time
    if date_only == "next":
        late |= clock == pd.Timedelta(0)
    pos = calendar.searchsorted(day.to_numpy(), side="left")
    is_session = day.isin(calendar).to_numpy()
    pos = pos + (late.to_numpy() & is_session)
    beyond = pos >= len(calendar)
    if beyond.any():
        raise CalendarUnknown(f"{day[beyond].min().date()} 之后的交易日不在日历里（日历止于 {calendar[-1].date()}）；"
                              "补长日历，或先去掉这些行")
    return pd.Series(calendar[pos], index=known_at.index, name=known_at.name)


def available_at(known_at: pd.Series, calendar: pd.DatetimeIndex, *, close_time: pd.Timedelta,
                 date_only: Literal["next", "same"] = "next") -> pd.Series:
    """同 next_session，但返回可直接填进特征表 available_at 列的时刻。

    视图把零点当作「只有日期」再顺延一天，所以这里给出当天 00:01，避免多晚一天。
    """
    return next_session(known_at, calendar, close_time=close_time, date_only=date_only) + pd.Timedelta(1, unit="min")


def asof_join(left: pd.DataFrame, right: pd.DataFrame, *, on: str, right_on: str, by: list[str] | None = None,
              tolerance: pd.Timedelta | None = None, allow_exact: bool = False) -> pd.DataFrame:
    """给 left 每行配上 right 里此前最近的一行。只向后看；默认同一时刻不算已知。

    保留 right_on 列供核对，行序与 left 相同。要向前取值用 forward_label。
    """
    by = by or []
    clash = (set(left.columns) & set(right.columns)) - set(by)
    if clash:
        raise LabError(f"两张表有同名列 {sorted(clash)}；先改名，免得分不清哪边的值")
    _times(left[on], on)
    _times(right[right_on], right_on)
    if right.duplicated([*by, right_on]).any():
        raise LabError(f"右表的 {[*by, right_on]} 有重复，无法确定取哪一行；先去重")
    order = left[on].argsort(kind="stable").to_numpy()
    joined = pd.merge_asof(left.iloc[order], right.sort_values(right_on, kind="stable"), left_on=on, right_on=right_on,
                           by=by or None, tolerance=tolerance, allow_exact_matches=allow_exact, direction="backward")
    joined.index = left.index[order]
    restore = pd.Series(range(len(order)), index=order).sort_index().to_numpy()
    return joined.iloc[restore]


def forward_label(prices: pd.DataFrame, bars: int) -> pd.DataFrame:
    """往后 bars 个交易日的收益，只能当标签。列名带 fwd_ 前缀，策略视图会拒收。"""
    if bars < 1:
        raise LabError("bars 须 ≥ 1")
    return (prices.shift(-bars) / prices - 1).add_prefix("fwd_")
