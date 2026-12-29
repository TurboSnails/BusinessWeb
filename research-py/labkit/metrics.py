"""绩效指标的唯一实现。输入都是净值 Series（首个值为起点，日期索引），口径由 Basis 写明。"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import pandas as pd

from .types import Basis

# 常数增长的净值算出的收益标准差是 1e-17 量级的浮点噪声，不是 0
ZERO_STD = 1e-12


@dataclass(frozen=True)
class Drawdown:
    depth: float                 # ≤ 0，小数
    peak: pd.Timestamp
    trough: pd.Timestamp


def _day(t) -> str:
    return str(t.date())


def _check_index(x: pd.Series, what: str) -> None:
    if not isinstance(x.index, pd.DatetimeIndex):
        raise ValueError(f"{what}的索引须为 DatetimeIndex")
    bad = np.flatnonzero(np.diff(x.index.asi8) <= 0)
    if len(bad):
        raise ValueError(f"{what}日期乱序或重复：{_day(x.index[bad[0] + 1])}，先排序去重")


def _check_nav(nav: pd.Series, min_len: int = 2) -> None:
    _check_index(nav, "净值")
    if len(nav) < min_len:
        raise ValueError(f"净值长度 {len(nav)}，至少要 {min_len}")
    v = nav.to_numpy(float)
    bad = np.flatnonzero(~(np.isfinite(v) & (v > 0)))
    if len(bad):
        raise ValueError(f"净值在 {_day(nav.index[bad[0]])} 是 {v[bad[0]]}，须为正的有限值")


def period_cash(cash: pd.Series, index: pd.DatetimeIndex) -> np.ndarray:
    """每个收益区间 (index[i-1], index[i]] 内逐日现金收益的复利。日频净值即当日值。"""
    _check_index(cash, "现金收益")
    missing = index[1:].difference(cash.index)
    if len(missing):
        raise ValueError(f"现金收益缺 {_day(missing[0])}")
    c = cash[(cash.index > index[0]) & (cash.index <= index[-1])]
    bad = c.index[~np.isfinite(c.to_numpy(float))]
    if len(bad):
        raise ValueError(f"现金收益在 {_day(bad[0])} 是空值")
    level = (1 + c).cumprod()[index[1:]].to_numpy(float)
    return level / np.r_[1.0, level[:-1]] - 1


def max_drawdown(nav: pd.Series) -> Drawdown:
    """净值对历史最高点的最大跌幅，起点算作最高点的候选。"""
    _check_nav(nav)
    dd = nav / nav.cummax() - 1
    trough = dd.idxmin()
    return Drawdown(float(dd[trough]), nav[:trough].idxmax(), trough)


def annual_return(nav: pd.Series, basis: Basis) -> float:
    """几何年化。年数按 basis.years：首尾日期差 / 365.25，或收益个数 / periods_per_year。"""
    _check_nav(nav)
    if basis.years == "calendar":
        years = (nav.index[-1] - nav.index[0]).days / 365.25
    else:
        years = (len(nav) - 1) / basis.periods_per_year
    return float((nav.iloc[-1] / nav.iloc[0]) ** (1 / years) - 1)


def _returns(nav: pd.Series) -> np.ndarray:
    v = nav.to_numpy(float)
    return v[1:] / v[:-1] - 1


def volatility(nav: pd.Series, basis: Basis) -> float:
    """逐期收益的样本标准差（ddof=1）× √periods_per_year。"""
    _check_nav(nav, 3)
    return float(_returns(nav).std(ddof=1) * np.sqrt(basis.periods_per_year))


def sharpe(nav: pd.Series, basis: Basis, cash: pd.Series | None = None) -> float | None:
    """超额收益均值 / 超额收益样本标准差 × √periods_per_year；标准差为 0 时返回 None。"""
    _check_nav(nav, 3)
    ex = _returns(nav)
    if basis.excess_over == "cash":
        if cash is None:
            raise ValueError("basis 要求减现金收益，须传入现金收益序列")
        ex = ex - period_cash(cash, nav.index)
    sd = ex.std(ddof=1)
    if sd <= ZERO_STD:
        return None
    return float(ex.mean() / sd * np.sqrt(basis.periods_per_year))


def summary(nav: pd.Series, basis: Basis, cash: pd.Series | None = None) -> dict:
    return {"cagr": annual_return(nav, basis), "maxdd": max_drawdown(nav).depth,
            "vol": volatility(nav, basis), "sharpe": sharpe(nav, basis, cash)}


def compare(s_nav: pd.Series, b_nav: pd.Series, basis: Basis, cash: pd.Series | None = None) -> dict:
    """策略对基准的扁平指标；x.*_pp 为百分点，x.dd_worse_pp 正数表示回撤更深。"""
    if not s_nav.index.equals(b_nav.index):
        raise ValueError("策略与基准净值的日期不一致，先对齐到同一组日期")
    s, b = summary(s_nav, basis, cash), summary(b_nav, basis, cash)
    out = {f"s.{k}": v for k, v in s.items()} | {f"b.{k}": v for k, v in b.items()}
    out["x.cagr_pp"] = 100 * (s["cagr"] - b["cagr"])
    out["x.dd_worse_pp"] = 100 * (abs(s["maxdd"]) - abs(b["maxdd"]))
    both = s["sharpe"] is not None and b["sharpe"] is not None
    out["x.sharpe"] = s["sharpe"] - b["sharpe"] if both else None
    return out
