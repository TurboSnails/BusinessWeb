"""时点对齐：公告什么时候算可知，表与表怎么向后连接。

时间一律是行情所在市场的当地时间、不带时区（见 types.py）。
"""

from __future__ import annotations

from typing import Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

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


def market_time(stamps: pd.Series, *, source_tz: str, market_tz: str) -> pd.Series:
    """将来源当地时间转成目标市场当地时间，供 parse 声明 raw_time 与构建特征使用。

    只有日期的消息按来源地该日结束处理。目标地零点再由日频接口保守处理。
    无法唯一对应一个时刻的当地时间须先核对来源。
    """
    local = _times(stamps, "来源时间")
    local = local.mask(local == local.dt.normalize(), local + pd.Timedelta(1, unit="D"))
    try:
        source, market = ZoneInfo(source_tz), ZoneInfo(market_tz)
    except (ZoneInfoNotFoundError, ValueError, TypeError) as exc:
        raise LabError("时区须为有效的 IANA 名称") from exc
    zoned = local.dt.tz_localize(source, ambiguous="NaT", nonexistent="NaT")
    if zoned.isna().any():
        raise LabError("来源时间落在夏令时切换的重复或不存在时段，请核对时间和偏移量")
    converted = zoned.dt.tz_convert(market).dt.tz_localize(None)
    # 去掉目标时区后，两次重复的当地时刻将无法区分，不能用于比较先后。
    if converted.dt.tz_localize(market, ambiguous="NaT", nonexistent="NaT").isna().any():
        raise LabError("目标市场时间落在夏令时切换的重复时段，请先核对时间")
    return converted


def _cutoffs(calendar: pd.DatetimeIndex, close_time: pd.Timedelta | pd.Series) -> pd.DatetimeIndex:
    if (not isinstance(calendar, pd.DatetimeIndex) or not len(calendar) or calendar.tz is not None
            or calendar.hasnans or not calendar.is_unique or not calendar.is_monotonic_increasing
            or not calendar.equals(calendar.normalize())):
        raise LabError("交易日历须为不带时区、严格递增、无空值的非空日期序列")
    if isinstance(close_time, pd.Series):
        if not close_time.index.equals(calendar) or not pd.api.types.is_timedelta64_dtype(close_time):
            raise LabError("逐日收盘时间须为以交易日历为索引的 Timedelta 序列")
        offsets = pd.TimedeltaIndex(close_time)
    elif isinstance(close_time, pd.Timedelta):
        offsets = pd.TimedeltaIndex([close_time])
    else:
        raise LabError("收盘时间须为 Timedelta 或按交易日给出的序列")
    if offsets.hasnans or offsets.min() <= pd.Timedelta(0) or offsets.max() >= pd.Timedelta(1, unit="D"):
        raise LabError("收盘时间须在当天零点之后、次日零点之前")
    return calendar + (offsets[0] if len(offsets) == 1 else offsets)


def next_session(known_at: pd.Series, calendar: pd.DatetimeIndex, *, close_time: pd.Timedelta | pd.Series,
                 date_only: Literal["next", "same"] = "next", funds_at: pd.Series | None = None) -> pd.Series:
    """最早可用交易日。消息和可选的资金可用时刻都须严格早于当日收盘。

    零点按只有日期处理。date_only="same" 仅在确知当天收盘前公布时用于消息，
    不放宽到账限制。提前收市时可传入逐日收盘时间。
    """
    if date_only not in ("next", "same"):
        raise LabError("date_only 只能是 next 或 same")
    cutoffs = _cutoffs(calendar, close_time)
    known = _times(known_at, "known_at")

    def earliest(stamps: pd.Series, defer_dates: bool) -> pd.Series:
        if not defer_dates:
            return stamps
        return stamps.mask(stamps == stamps.dt.normalize(), stamps + pd.Timedelta(1, unit="D"))

    ready = earliest(known, date_only == "next")
    if funds_at is not None:
        if not funds_at.index.equals(known_at.index):
            raise LabError("资金可用时间索引须与消息逐行一致")
        funds = earliest(_times(funds_at, "资金可用时间"), True)
        ready = ready.where(ready >= funds, funds)
    pos = cutoffs.searchsorted(ready.to_numpy(), side="right")
    beyond = pos >= len(calendar)
    if beyond.any():
        raise CalendarUnknown(f"{ready[beyond].min().date()} 起没有可用交易日（日历止于 {calendar[-1].date()}），请补长日历")
    return pd.Series(calendar[pos], index=known_at.index, name=known_at.name)


def available_at(known_at: pd.Series, calendar: pd.DatetimeIndex, *, close_time: pd.Timedelta | pd.Series,
                 date_only: Literal["next", "same"] = "next") -> pd.Series:
    """返回特征表可知时间。保留日内发布时间，不能把当天下午才发布的数值提前到凌晨。

    零点按只有日期处理。为避免视图再顺延一日，可用日最早标为 00:01。
    """
    day = next_session(known_at, calendar, close_time=close_time, date_only=date_only)
    floor = day + pd.Timedelta(1, unit="min")
    # 极早收市时也不能把发布记录顺延到该日收市之后。
    if isinstance(close_time, pd.Series):
        close = day + close_time.reindex(pd.DatetimeIndex(day)).to_numpy()
    else:
        close = day + close_time
    floor = floor.where(floor < close, day + pd.Timedelta(1, unit="ns"))
    timed = (known_at > day) & (known_at.dt.normalize() == day)
    return floor.where(~timed, known_at)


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
