"""labkit 指标：手算样例与反例（反例取自 D 审计里的真实错误）。"""

import math

import numpy as np
import pandas as pd
import pytest

from labkit import metrics as M
from labkit.types import Basis

CAL = Basis(years="calendar", periods_per_year=252, excess_over="zero")
PER = Basis(years="periods", periods_per_year=12, excess_over="zero")


def nav(values, start="2020-01-01", freq="D"):
    return pd.Series(values, index=pd.date_range(start, periods=len(values), freq=freq), dtype=float)


def test_first_day_loss_counts_in_drawdown():
    # D 审计：多份实现漏掉起点 1，首期亏损报成小回撤
    dd = M.max_drawdown(nav([1.0, 0.9, 0.95, 1.1, 1.2]))
    assert dd.depth == pytest.approx(-0.10)
    assert (dd.peak, dd.trough) == (pd.Timestamp("2020-01-01"), pd.Timestamp("2020-01-02"))


def test_drawdown_peak_is_the_one_before_trough():
    dd = M.max_drawdown(nav([1, 2, 1.8, 3, 1.5, 4]))
    assert dd.depth == pytest.approx(-0.5)
    assert (dd.peak, dd.trough) == (pd.Timestamp("2020-01-04"), pd.Timestamp("2020-01-05"))


def test_no_drawdown_is_zero():
    assert M.max_drawdown(nav([1, 2, 3])).depth == 0.0


def test_annual_return_calendar_and_periods():
    s = pd.Series([1.0, 1.21], index=pd.to_datetime(["2020-01-01", "2022-01-01"]))
    assert M.annual_return(s, CAL) == pytest.approx(1.21 ** (365.25 / 731) - 1)
    m = nav([1.0] + [1.0] * 23 + [1.21], freq="MS")
    assert M.annual_return(m, PER) == pytest.approx(0.1)


def test_volatility_and_sharpe_by_hand():
    s = nav([1.0, 1.1, 1.1 * 0.95, 1.1 * 0.95 * 1.03], freq="MS")
    r = np.array([0.10, -0.05, 0.03])
    assert M.volatility(s, PER) == pytest.approx(r.std(ddof=1) * math.sqrt(12))
    assert M.sharpe(s, PER) == pytest.approx(r.mean() / r.std(ddof=1) * math.sqrt(12))


def test_sharpe_subtracts_compounded_cash():
    basis = Basis("periods", 12, "cash")
    s = nav([1.0, 1.1, 1.045, 1.07635], start="2020-01-31", freq="ME")
    cash = pd.Series(0.001, index=pd.date_range("2020-01-31", "2020-04-30", freq="D"))
    days = np.diff(s.index).astype("timedelta64[D]").astype(int)
    ex = s.pct_change().dropna().to_numpy() - (1.001 ** days - 1)
    assert M.sharpe(s, basis, cash) == pytest.approx(ex.mean() / ex.std(ddof=1) * math.sqrt(12))


def test_sharpe_cash_must_be_given_and_cover_dates():
    basis = Basis("periods", 252, "cash")
    s = nav([1, 1.1, 1.0])
    with pytest.raises(ValueError, match="现金"):
        M.sharpe(s, basis)
    with pytest.raises(ValueError, match="2020-01-03"):
        M.sharpe(s, basis, pd.Series(0.0, index=s.index[:2]))
    with pytest.raises(ValueError, match="2020-01-02"):
        M.sharpe(s, basis, pd.Series([0.0, np.nan, 0.0], index=s.index))


@pytest.mark.parametrize("values", [[1, 1, 1, 1], [1.0, 1.01, 1.01 ** 2, 1.01 ** 3]])
def test_sharpe_is_none_when_std_is_zero(values):
    assert M.sharpe(nav(values), CAL) is None


@pytest.mark.parametrize("values, text", [
    ([1.0, np.nan, 1.1], "2020-01-02"),
    ([1.0, 0.0, 1.1], "2020-01-02"),
    ([1.0, 1.1, -1.0], "2020-01-03"),
    ([1.0, np.inf, 1.1], "2020-01-02"),
    ([1.0], "长度"),
])
def test_bad_nav_points_at_position(values, text):
    with pytest.raises(ValueError, match=text):
        M.max_drawdown(nav(values))


def test_unsorted_or_duplicate_dates_rejected():
    s = nav([1.0, 1.1, 1.2])
    with pytest.raises(ValueError, match="2020-01-02"):
        M.max_drawdown(s.iloc[[0, 2, 1]])
    with pytest.raises(ValueError, match="2020-01-01"):
        M.max_drawdown(s.iloc[[0, 0, 1]])
    with pytest.raises(ValueError, match="DatetimeIndex"):
        M.max_drawdown(pd.Series([1.0, 1.1]))


def test_std_needs_three_points():
    with pytest.raises(ValueError, match="长度"):
        M.volatility(nav([1, 1.1]), CAL)


def test_summary_and_compare_names_and_units():
    s, b = nav([1.0, 0.8, 1.3]), nav([1.0, 0.9, 1.2])
    assert set(M.summary(s, CAL)) == {"cagr", "maxdd", "vol", "sharpe"}
    c = M.compare(s, b, CAL)
    assert c["x.cagr_pp"] == pytest.approx(100 * (c["s.cagr"] - c["b.cagr"]))
    assert c["x.dd_worse_pp"] == pytest.approx(10.0)  # 20% 对 10%，正数 = 回撤更深
    assert c["x.sharpe"] == pytest.approx(c["s.sharpe"] - c["b.sharpe"])
    assert set(c) == {f"{p}.{k}" for p in "sb" for k in ("cagr", "maxdd", "vol", "sharpe")} | {
        "x.cagr_pp", "x.dd_worse_pp", "x.sharpe"}


def test_compare_needs_same_dates_and_keeps_none_sharpe():
    s = nav([1.0, 0.8, 1.3])
    with pytest.raises(ValueError, match="日期"):
        M.compare(s, nav([1.0, 0.9, 1.2], start="2021-01-01"), CAL)
    assert M.compare(s, nav([1, 1, 1]), CAL)["x.sharpe"] is None
