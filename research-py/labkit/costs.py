"""交易成本与现金收益。成本只按比例计，不含滑点、最低佣金与整手。"""

from __future__ import annotations

from bisect import bisect_right
from collections.abc import Mapping
from dataclasses import dataclass, field

import numpy as np
import pandas as pd

from factorlab.backtest import DEFAULT_COSTS


@dataclass(frozen=True)
class FlatCost:
    """买卖同价：bps 基点 × 成交额占净值的比例。"""

    bps: float

    def trade(self, date: pd.Timestamp, asset: str, delta_w: float) -> float:
        return self.bps / 1e4 * abs(delta_w)

    def scaled(self, k: float) -> FlatCost:
        return FlatCost(self.bps * k)


@dataclass(frozen=True)
class SideCost:
    """买卖分开；by_asset 按资产覆盖（买入基点，卖出基点）。"""

    buy_bps: float
    sell_bps: float
    by_asset: Mapping[str, tuple[float, float]] = field(default_factory=dict)

    def trade(self, date: pd.Timestamp, asset: str, delta_w: float) -> float:
        buy, sell = self.by_asset.get(asset, (self.buy_bps, self.sell_bps))
        return (buy if delta_w > 0 else sell) / 1e4 * abs(delta_w)

    def scaled(self, k: float) -> SideCost:
        return SideCost(self.buy_bps * k, self.sell_bps * k, {a: (b * k, s * k) for a, (b, s) in self.by_asset.items()})


@dataclass(frozen=True)
class DatedCost:
    """费率随日期变化。table：((生效日, 买入费率, 卖出费率), ...) 按生效日升序，费率是小数；早于首条用首条。"""

    table: tuple[tuple[str, float, float], ...]

    def __post_init__(self) -> None:
        starts = [pd.Timestamp(row[0]) for row in self.table]
        if not starts or starts != sorted(set(starts)):
            raise ValueError("费率表须非空，且生效日递增不重复")
        object.__setattr__(self, "_starts", starts)

    @classmethod
    def from_factorlab(cls, market: str) -> DatedCost:
        """佣金 + 印花税 + 其他双边费用，数字全部取自 factorlab.backtest，不在这里另存一份。"""
        if market not in DEFAULT_COSTS:
            raise ValueError(f"factorlab 没有 {market!r} 的费率表，可选 {sorted(DEFAULT_COSTS)}")
        model = DEFAULT_COSTS[market]
        starts = [row[0] for row in model.stamp] or ["1900-01-01"]
        return cls(tuple((d, *model.rates(d)) for d in starts))

    def trade(self, date: pd.Timestamp, asset: str, delta_w: float) -> float:
        _, buy, sell = self.table[max(bisect_right(self._starts, date) - 1, 0)]
        return (buy if delta_w > 0 else sell) * abs(delta_w)

    def scaled(self, k: float) -> DatedCost:
        return DatedCost(tuple((d, b * k, s * k) for d, b, s in self.table))


def zero_cash(calendar: pd.DatetimeIndex) -> pd.Series:
    return pd.Series(0.0, index=calendar)


def annual_rate_to_daily(rate: pd.Series, calendar: pd.DatetimeIndex, day_count: int) -> pd.Series:
    """年利率（小数，按公布日）→ 每个交易日的现金收益。

    t 日的收益用上一交易日已公布的利率。day_count=252 时每个交易日计 1/252；360 或 365 时按自然日天数计。
    日历首日没有上一交易日，收益记 0。
    """
    if day_count not in (252, 360, 365):
        raise ValueError(f"day_count 只能是 252、360 或 365，收到 {day_count}")
    if not rate.index.is_monotonic_increasing or rate.isna().any():
        raise ValueError("利率序列须按日期递增且没有空值")
    known = rate.reindex(calendar, method="ffill").shift(1)
    days = np.ones(len(calendar)) if day_count == 252 else calendar.to_series().diff().dt.days.to_numpy(float)
    out = known * days / day_count
    if len(out):
        out.iloc[0] = 0.0
    if out.isna().any():
        raise ValueError(f"{out.index[out.isna()][0].date()} 之前没有已公布的利率")
    return out
