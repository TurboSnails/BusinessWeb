"""决策日与成交日。只看交易日历，不看行情。"""

from __future__ import annotations

import pandas as pd

from .errors import CalendarUnknown
from .types import FillRule, Schedule


def day(t) -> pd.Timestamp:
    out = pd.Timestamp(t)
    if out.tzinfo is not None or out != out.normalize():
        raise ValueError(f"交易日须是不带时区的零点日期，收到 {t!r}")
    return out


def position(t: pd.Timestamp, calendar: pd.DatetimeIndex) -> int:
    pos = int(calendar.searchsorted(t))
    if pos == len(calendar) or calendar[pos] != t:
        raise ValueError(f"{t.date()} 不在交易日历里")
    return pos


def is_decision_day(schedule: Schedule, t, calendar: pd.DatetimeIndex) -> bool:
    t = day(t)
    pos = position(t, calendar)
    if schedule.months and t.month not in schedule.months:
        return False
    if schedule.every == "day":
        return True
    if pos + 1 == len(calendar):
        raise CalendarUnknown(f"交易日历止于 {t.date()}，不知道下一个交易日，无法判断当天是不是决策日；请把日历补长")
    following = calendar[pos + 1]
    if schedule.every == "month_end":
        return (following.year, following.month) != (t.year, t.month)
    return following.isocalendar()[:2] != t.isocalendar()[:2]


def decision_days(schedule: Schedule, calendar: pd.DatetimeIndex, start, end) -> pd.DatetimeIndex:
    window = calendar[(calendar >= day(start)) & (calendar <= day(end))]
    return pd.DatetimeIndex([t for t in window if is_decision_day(schedule, t, calendar)])


def fill_date(rule: FillRule, decided_on, calendar: pd.DatetimeIndex) -> pd.Timestamp | None:
    """成交日；日历还不够长时返回 None。"""
    decided_on = day(decided_on)
    pos = position(decided_on, calendar)
    if rule.lag_bars is not None:
        target = pos + rule.lag_bars
        return calendar[target] if target < len(calendar) else None
    month = decided_on.to_period("M") + rule.month_offset
    first = int(calendar.searchsorted(month.to_timestamp()))
    after = int(calendar.searchsorted((month + 1).to_timestamp()))
    target = first + rule.month_day - 1
    if target < after:
        return calendar[target]
    if after < len(calendar):
        raise ValueError(f"{month} 只有 {after - first} 个交易日，没有第 {rule.month_day} 个；请改小 month_day")
    return None
