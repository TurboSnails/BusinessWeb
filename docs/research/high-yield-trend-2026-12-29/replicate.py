"""美国高收益债跌破 10 个月均线时改持短期国库券：第二份独立计算。用法 python replicate.py <inputs 目录> <输出 json>

照 PLAN.md 从头再写一遍，只用标准库、numpy、pandas、scipy；不导入 labkit，也不看主实现——否则同一个错会出现两次。
输入目录由 replicate 命令备好，文件名同 inputs.lock.json。写的时候要先看数据：stored 是 inputs 的在本目录 inputs/，
是 snapshot 的在 research-py/.snapshots/<sha256 前两位>/<sha256>。
stored 是 factor-data 的（行情库）只许这样读：from labkit.inputs import load_prices
输出的名字与 results.json 相同（小数，不是百分数），至少要有：s.cagr、s.maxdd、b.cagr、b.maxdd
可在输出 json 旁边另写 nav.csv（date, nav），命令会逐日比较。
"""

import json
import sys
from pathlib import Path
import numpy as np
import pandas as pd
from scipy import stats


# ---------------------------------------------------------------------------
# Data loading
# ---------------------------------------------------------------------------

def load_prices(path: Path) -> pd.Series:
    """Load adjclose prices from Yahoo Finance JSON snapshot."""
    with open(path) as f:
        d = json.load(f)
    r = d["chart"]["result"][0]
    import zoneinfo
    tz = zoneinfo.ZoneInfo(r["meta"]["exchangeTimezoneName"])
    from datetime import datetime
    dates = [datetime.fromtimestamp(t, tz=tz).date() for t in r["timestamp"]]
    prices = r["indicators"]["adjclose"][0]["adjclose"]
    s = pd.Series(prices, index=pd.to_datetime(dates), dtype=float)
    return s.dropna()


def load_irx(path: Path) -> pd.Series:
    """Load IRX rate (percent) dropping nulls."""
    with open(path) as f:
        d = json.load(f)
    r = d["chart"]["result"][0]
    import zoneinfo
    tz = zoneinfo.ZoneInfo(r["meta"]["exchangeTimezoneName"])
    from datetime import datetime
    dates = [datetime.fromtimestamp(t, tz=tz).date() for t in r["timestamp"]]
    closes = r["indicators"]["quote"][0]["close"]
    s = pd.Series(closes, index=pd.to_datetime(dates), dtype=float)
    return s.dropna()


# ---------------------------------------------------------------------------
# Cash daily returns
# ---------------------------------------------------------------------------

def cash_returns(cal: pd.DatetimeIndex, irx: pd.Series) -> pd.Series:
    """Daily cash return on trading calendar.
    r_t = last_rate_on_or_before(t-1) / 100 * nat_days(t-1, t) / 360
    Uses dense daily ffill so IRX values on non-VWEHX days are not lost.
    """
    # Build a dense daily series of IRX (every calendar day) so that rates
    # on non-VWEHX trading days (e.g. some holidays) are captured.
    dense_idx = pd.date_range(irx.index.min(), cal.max(), freq="D")
    irx_dense = irx.reindex(dense_idx).ffill()
    # For trading day i, rate = last IRX on or before cal[i-1]
    # = irx_dense value on cal[i-1]
    rate_on_cal = irx_dense.reindex(cal)  # rate known each calendar day
    rate_prev = rate_on_cal.shift(1)       # rate known before day i
    nat_days = pd.Series(
        [(cal[i] - cal[i-1]).days for i in range(len(cal))],
        index=cal, dtype=float
    )
    nat_days.iloc[0] = 0.0
    return rate_prev / 100.0 * nat_days / 360.0


# ---------------------------------------------------------------------------
# Month-end dates
# ---------------------------------------------------------------------------

def month_ends(cal: pd.DatetimeIndex) -> pd.DatetimeIndex:
    """Last trading day of each month in the calendar."""
    s = pd.Series(cal, index=cal)
    return pd.DatetimeIndex(s.groupby(s.dt.to_period("M")).last().values)


# ---------------------------------------------------------------------------
# Signal: 1 = hold, 0 = cash. Decided at each month-end using n_months months.
# Returns series indexed on calendar with the *position to hold going into next day*.
# ---------------------------------------------------------------------------

def compute_signal(prices: pd.Series, cal: pd.DatetimeIndex, n_months: int = 10,
                   price_start: pd.Timestamp = None) -> pd.Series:
    """Signal decided at each month-end, applied from next trading day onward.
    price_start: first date the instrument has data. The month containing price_start
    counts as month-end #1 (PLAN §3: 数据的第一个月不管从哪天开始，都算一个月末).
    """
    me = month_ends(cal)
    if price_start is not None:
        # First month-end to count = last VWEHX calendar day in the month of price_start
        cutoff = pd.Timestamp(price_start.year, price_start.month, 1)
        me = me[me >= cutoff]
    # monthly closes aligned to month-ends (ffill so partial first month gets a price)
    px_me = prices.reindex(me).ffill()
    # need n_months month-ends to form a decision
    decisions = {}
    for i in range(len(me)):
        if i < n_months - 1:
            continue
        window = px_me.iloc[i - n_months + 1: i + 1]
        ma = window.mean()
        cur = px_me.iloc[i]
        decisions[me[i]] = 1 if cur > ma else 0
    return pd.Series(decisions, dtype=float)


# ---------------------------------------------------------------------------
# Single strategy back-test
# ---------------------------------------------------------------------------

def backtest(
    prices: pd.Series,
    cal: pd.DatetimeIndex,
    cash_ret: pd.Series,
    n_months: int = 10,
    cost: float = 0.001,
    lag: int = 1,         # 1 = next day, 6 = late
    start_date=None,
    end_date=None,
    price_start: pd.Timestamp = None,
    free_exec_date: pd.Timestamp = None,  # date whose trade is free (None → use sub_cal[0])
) -> dict:
    """
    Returns dict with keys: nav_s (strategy), nav_b (benchmark), pos (daily eod), sub_cal.
    Both start at 1 on first_day.
    cost is MULTIPLICATIVE: nav *= (1 - cost * |delta_w|) after recording gross return.
    PLAN §3: only the trade on free_exec_date is free; if first day's decision is "not hold",
    subsequent trades are charged normally.
    """
    if start_date is None:
        # first decision: n_months-th month-end for this instrument
        signal_me = month_ends(cal)
        if price_start is not None:
            cutoff = pd.Timestamp(price_start.year, price_start.month, 1)
            signal_me = signal_me[signal_me >= cutoff]
        first_decision_date = signal_me[n_months - 1]
        after = cal[cal > first_decision_date]
        first_day = after[lag - 1]
    else:
        first_day = pd.Timestamp(start_date)

    if end_date is None:
        last_day = pd.Timestamp("2026-11-30")
    else:
        last_day = pd.Timestamp(end_date)

    sub_cal = cal[(cal >= first_day) & (cal <= last_day)]

    signal = compute_signal(prices, cal, n_months=n_months, price_start=price_start)
    # decision at me_date → executed at lag-th trading day after me_date
    exec_dates = {}
    for me_date, sig in signal.items():
        after = cal[cal > me_date]
        if len(after) >= lag:
            exec_dates[after[lag - 1]] = sig

    exec_series = pd.Series(exec_dates, dtype=float).sort_index()

    # pos_eod: position at END of each day (new position takes effect next day)
    # PLAN: "成交当天的涨跌和利息归旧仓位" = on exec day, OLD position earns returns
    pos_eod = exec_series.reindex(sub_cal).ffill().fillna(0.0)
    # position for RETURN calculation = pos at END of previous day
    pos_ret = pos_eod.shift(1).fillna(0.0)

    # Delta weight for cost calculation (change in eod position)
    delta_w = (pos_eod - pos_eod.shift(1).fillna(0.0)).abs()
    # PLAN §3: "只有窗口首日成交的那次建仓不收；首日决定若不持有，后面买入照常收"
    # = zero cost only on the designated free date (default: sub_cal[0])
    free_date = free_exec_date if free_exec_date is not None else sub_cal[0]
    if free_date in delta_w.index:
        delta_w.loc[free_date] = 0.0

    # Daily asset returns
    px_sub = prices.reindex(sub_cal).ffill()
    asset_ret = px_sub.pct_change().fillna(0.0)
    cash_sub = cash_ret.reindex(sub_cal).fillna(0.0)

    # Gross daily return (old position earns today's returns)
    gross_ret = pos_ret * asset_ret + (1 - pos_ret) * cash_sub
    gross_ret.iloc[0] = 0.0  # first day: nav = 1 by definition

    # Benchmark: buy and hold from first day
    bench_ret = asset_ret.copy()
    bench_ret.iloc[0] = 0.0

    # PLAN §3 cost rule: 先记旧仓位涨跌和利息，再从收盘净值里扣
    # nav[d] = nav[d-1] * (1 + gross_ret[d]) * (1 - cost * delta_w[d])
    cost_factor = 1.0 - cost * delta_w
    nav_s = (1 + gross_ret).cumprod() * cost_factor.cumprod()
    # Normalize: nav_s[0] should be 1 (cost on day 0 is 0, gross_ret[0] is 0 → (1+0)*(1-0)=1 ✓)
    nav_b = (1 + bench_ret).cumprod()

    return {"nav_s": nav_s, "nav_b": nav_b, "pos": pos_eod, "sub_cal": sub_cal}


# ---------------------------------------------------------------------------
# Metrics
# ---------------------------------------------------------------------------

def cagr(nav: pd.Series) -> float:
    days = (nav.index[-1] - nav.index[0]).days
    return float(nav.iloc[-1] ** (365.25 / days) - 1)


def maxdd(nav: pd.Series) -> float:
    roll_max = nav.cummax()
    dd = (nav - roll_max) / roll_max
    return float(dd.min())


def metrics_pair(nav_s: pd.Series, nav_b: pd.Series) -> dict:
    sc = cagr(nav_s); bc = cagr(nav_b)
    sm = maxdd(nav_s); bm = maxdd(nav_b)
    return {
        "s.cagr": sc, "s.maxdd": sm,
        "b.cagr": bc, "b.maxdd": bm,
        "x.cagr_pp": (sc - bc) * 100,
        "x.dd_worse_pp": (abs(sm) - abs(bm)) * 100,
    }


# ---------------------------------------------------------------------------
# Constant-weight benchmark (k)
# ---------------------------------------------------------------------------

def constant_weight_bt(
    prices: pd.Series,
    cal: pd.DatetimeIndex,
    cash_ret: pd.Series,
    hold_share: float,
    cost: float = 0.001,
    is_fund: bool = True,
    sub_cal: pd.DatetimeIndex = None,
    lag: int = 1,
) -> dict:
    if sub_cal is None:
        raise ValueError("sub_cal required")
    px_sub = prices.reindex(sub_cal).ffill()
    asset_ret = px_sub.pct_change().fillna(0.0)
    asset_ret.iloc[0] = 0.0
    cash_sub = cash_ret.reindex(sub_cal).fillna(0.0)

    if is_fund:
        # Fund: rebalanced every day at close, free
        nav = pd.Series(1.0, index=sub_cal)
        for i in range(1, len(sub_cal)):
            r = hold_share * asset_ret.iloc[i] + (1 - hold_share) * cash_sub.iloc[i]
            nav.iloc[i] = nav.iloc[i-1] * (1 + r)
    else:
        # ETF: rebalance at each decision day's next trading day, with cost
        me = month_ends(cal)
        # decision days that fall within sub_cal window
        rebal_days = []
        for me_date in me:
            after = cal[cal > me_date]
            if len(after) >= lag:
                rd = after[lag - 1]
                if rd >= sub_cal[0] and rd <= sub_cal[-1]:
                    rebal_days.append(rd)
        rebal_set = set(rebal_days)
        cur_w = hold_share  # initial
        nav = pd.Series(1.0, index=sub_cal)
        cur_nav = 1.0
        for i in range(1, len(sub_cal)):
            d = sub_cal[i]
            ra = asset_ret.iloc[i]
            rc = cash_sub.iloc[i]
            # old (drifted) position earns today's return
            gross = cur_w * ra + (1 - cur_w) * rc
            # update drifted weight after today's return
            new_port = cur_nav * (1 + gross)
            asset_portion = cur_nav * cur_w * (1 + ra)
            drifted_w = asset_portion / new_port if new_port > 0 else cur_w
            # rebalance if scheduled
            target_w = hold_share if d in rebal_set else drifted_w
            cost_charge = abs(target_w - drifted_w) * cost
            cur_nav = new_port * (1 - cost_charge)
            cur_w = target_w
            nav.iloc[i] = cur_nav

    return {"nav_k": nav}


# ---------------------------------------------------------------------------
# Exit analysis
# ---------------------------------------------------------------------------

def find_exits(pos: pd.Series, cal: pd.DatetimeIndex) -> list:
    """Return list of (start_month_end, end_month_end_or_None) for each exit."""
    me = month_ends(cal)
    signal = {}
    # reconstruct signal from position (position changes at exec points)
    # Easier: recompute from raw signal
    # We receive pos (daily), need to find contiguous zero-runs aligned to month-end decisions
    # An exit = consecutive month-ends all deciding 0
    # We'll work from pos directly: find consecutive zero blocks starting at exec dates
    # Actually let's just take the pos at each month-end+lag to read signal
    # We'll accept the signal from the caller
    raise NotImplementedError("use find_exits_from_signal")


def find_exits_from_signal(signal: dict, me: pd.DatetimeIndex) -> list:
    """signal: {me_date: 0 or 1}. Returns list of exit runs as (first_me, last_me)."""
    exits = []
    in_exit = False
    start = None
    last = None
    for d in me:
        if d not in signal:
            continue
        s = signal[d]
        if s == 0:
            if not in_exit:
                in_exit = True
                start = d
            last = d
        else:
            if in_exit:
                exits.append((start, last))
                in_exit = False
    if in_exit:
        exits.append((start, last))
    return exits


# ---------------------------------------------------------------------------
# Full computation for one instrument
# ---------------------------------------------------------------------------

def run_instrument(
    ticker: str,
    prices: pd.Series,
    cal: pd.DatetimeIndex,
    cash_ret: pd.Series,
    n_months: int = 10,
    cost: float = 0.001,
    lag: int = 1,
    is_fund: bool = True,
    prefix: str = "",
    price_start: pd.Timestamp = None,
) -> dict:
    if price_start is None:
        price_start = prices.index[0]
    bt = backtest(prices, cal, cash_ret, n_months=n_months, cost=cost, lag=lag,
                  price_start=price_start)
    nav_s, nav_b, pos, sub_cal = bt["nav_s"], bt["nav_b"], bt["pos"], bt["sub_cal"]
    m = metrics_pair(nav_s, nav_b)
    out = {}
    p = prefix
    out[p + "s.cagr"] = m["s.cagr"]
    out[p + "s.maxdd"] = m["s.maxdd"]
    out[p + "b.cagr"] = m["b.cagr"]
    out[p + "b.maxdd"] = m["b.maxdd"]
    out[p + "x.cagr_pp"] = m["x.cagr_pp"]
    out[p + "x.dd_worse_pp"] = m["x.dd_worse_pp"]

    # exits
    signal_dict = dict(compute_signal(prices, cal, n_months=n_months, price_start=price_start))
    me = month_ends(cal)
    exits = find_exits_from_signal(signal_dict, me)
    # filter exits to those within backtest window
    exits = [(s, e) for s, e in exits if e >= sub_cal[0]]
    out[p + "e.exits"] = len(exits)
    hold_share = float(pos.mean())
    out[p + "e.hold_share"] = hold_share

    # best exit = one whose removal gives lowest (cagr_diff - dd_worse)
    best_exit_pair = None  # store actual (start, end) pair
    if exits:
        worst_stat = None
        for ex_start, ex_end in exits:
            # override signal: set all month-ends in this exit to 1
            sig_mod = dict(signal_dict)
            for d in me:
                if d >= ex_start and d <= ex_end:
                    sig_mod[d] = 1
            bt2 = _backtest_with_signal(sig_mod, prices, cal, cash_ret, cost=cost, lag=lag, sub_cal=sub_cal)
            m2 = metrics_pair(bt2["nav_s"], bt2["nav_b"])
            stat2 = m2["x.cagr_pp"] - m2["x.dd_worse_pp"]
            if worst_stat is None or stat2 < worst_stat:
                worst_stat = stat2
                best_exit_pair = (ex_start, ex_end)
        out[p + "e.best_exit_year"] = int(best_exit_pair[0].year) if best_exit_pair else None

    # constant-weight k (fund only for main)
    if is_fund:
        k = constant_weight_bt(prices, cal, cash_ret, hold_share, cost=cost, is_fund=True, sub_cal=sub_cal)
        out[p + "k.cagr"] = cagr(k["nav_k"])
        out[p + "k.maxdd"] = maxdd(k["nav_k"])

    return out, nav_s, nav_b, pos, sub_cal, signal_dict, exits, hold_share, best_exit_pair


def _backtest_with_signal(
    signal_dict: dict,
    prices: pd.Series,
    cal: pd.DatetimeIndex,
    cash_ret: pd.Series,
    cost: float,
    lag: int,
    sub_cal: pd.DatetimeIndex,
) -> dict:
    """Like backtest() but uses a pre-built signal dict."""
    exec_dates = {}
    for me_date, sig in signal_dict.items():
        after = cal[cal > me_date]
        if len(after) >= lag:
            exec_dates[after[lag - 1]] = sig

    exec_series = pd.Series(exec_dates, dtype=float).sort_index()
    pos_eod = exec_series.reindex(sub_cal).ffill().fillna(0.0)
    pos_ret = pos_eod.shift(1).fillna(0.0)
    delta_w = (pos_eod - pos_eod.shift(1).fillna(0.0)).abs()
    # Zero cost only on sub_cal[0] (window's first day)
    delta_w.iloc[0] = 0.0

    px_sub = prices.reindex(sub_cal).ffill()
    asset_ret = px_sub.pct_change().fillna(0.0)
    bench_ret = asset_ret.copy(); bench_ret.iloc[0] = 0.0
    cash_sub = cash_ret.reindex(sub_cal).fillna(0.0)

    gross_ret = pos_ret * asset_ret + (1 - pos_ret) * cash_sub
    gross_ret.iloc[0] = 0.0
    cost_factor = 1.0 - cost * delta_w
    nav_s = (1 + gross_ret).cumprod() * cost_factor.cumprod()
    nav_b = (1 + bench_ret).cumprod()
    return {"nav_s": nav_s, "nav_b": nav_b, "pos": pos_eod}


# ---------------------------------------------------------------------------
# Shift permutation test (vectorized)
# ---------------------------------------------------------------------------

def shift_pvalue(signal_dict: dict, prices: pd.Series, cal: pd.DatetimeIndex,
                 cash_ret: pd.Series, cost: float, lag: int, sub_cal: pd.DatetimeIndex,
                 actual_stat: float) -> float:
    # PLAN: "把 1980-10-31 到 2026-11-30 每个月末的决定排成一列"
    end_date = pd.Timestamp("2026-11-30")
    me_dates = sorted(d for d in signal_dict.keys() if d <= end_date)
    sigs = np.array([signal_dict[d] for d in me_dates])
    n = len(sigs)
    count_ge = 0
    for k in range(1, n):
        shifted = np.roll(sigs, k)
        sig_mod = {me_dates[i]: int(shifted[i]) for i in range(n)}
        bt = _backtest_with_signal(sig_mod, prices, cal, cash_ret, cost=cost, lag=lag, sub_cal=sub_cal)
        m = metrics_pair(bt["nav_s"], bt["nav_b"])
        stat = m["x.cagr_pp"] - m["x.dd_worse_pp"]
        if stat >= actual_stat:
            count_ge += 1
    return (1 + count_ge) / n  # denominator = (n-1) + 1 = n per PLAN


# ---------------------------------------------------------------------------
# Six credit downturn periods
# ---------------------------------------------------------------------------

DOWNTURNS = {
    "1990":    ("1989-07-01", "1991-03-31"),
    "2000_02": ("2000-01-01", "2002-12-31"),
    "2007_09": ("2007-06-01", "2009-12-31"),
    "2015_16": ("2015-01-01", "2016-12-31"),
    "2020":    ("2020-01-01", "2020-12-31"),
    "2022":    ("2022-01-01", "2022-12-31"),
}


def _extract_segment(nav: pd.Series, cal: pd.DatetimeIndex,
                     start_str: str, end_str: str) -> pd.Series:
    """Extract a segment of nav normalized from the previous trading day's value.
    PLAN §5: 先算完整个窗口的净值，再截取，从段首前一个交易日的净值起算。
    Returns series starting at prev_day (value=1.0) so cagr() uses (last - prev_day).days
    and maxdd() starts the high-water from the prev_day reference.
    """
    s = pd.Timestamp(start_str) if start_str else nav.index[0]
    e = pd.Timestamp(end_str) if end_str else nav.index[-1]
    sub_nav = nav[(nav.index >= s) & (nav.index <= e)]
    if len(sub_nav) == 0:
        return pd.Series(dtype=float)
    before = nav[nav.index < s]
    if len(before) > 0:
        prev_day = before.index[-1]
        ref = float(before.iloc[-1])
        # Prepend prev_day at 1.0 so year calculation starts from prev_day
        normalized = sub_nav / ref
        return pd.concat([pd.Series([1.0], index=[prev_day]), normalized])
    else:
        # No prior day: segment starts at the window start, normalize to 1
        return sub_nav / float(nav.iloc[0])


def segment_maxdd(nav: pd.Series, start_str: str, end_str: str) -> float:
    """Max drawdown within a date segment, normalized from previous trading day.
    PLAN §5: 先算完整个窗口的净值，再截取，从段首前一个交易日的净值起算。
    """
    # Note: nav passed here should already be the FULL window nav (not reset to 1 at segment start)
    s = pd.Timestamp(start_str)
    e = pd.Timestamp(end_str)
    # Extract from full nav: include value just before as reference
    all_before = nav[nav.index < s]
    sub = nav[(nav.index >= s) & (nav.index <= e)]
    if len(sub) == 0:
        return float("nan")
    # Prepend the reference value (last nav before segment start)
    if len(all_before) > 0:
        ref_val = all_before.iloc[-1]
        combined = pd.concat([pd.Series([ref_val], index=[all_before.index[-1]]), sub])
    else:
        combined = sub
    roll_max = combined.cummax()
    dd = (combined - roll_max) / roll_max
    # Return maxdd for the segment portion only (not the prepended reference day)
    return float(dd.reindex(sub.index).min())


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------

def main(inputs: Path, out: Path) -> None:
    irx = load_irx(inputs / "irx.json")
    vwehx = load_prices(inputs / "vwehx.json")
    hyg = load_prices(inputs / "hyg.json")
    jnk = load_prices(inputs / "jnk.json")
    prhyx = load_prices(inputs / "prhyx.json")

    cal = pd.DatetimeIndex(sorted(vwehx.index))
    cash_ret = cash_returns(cal, irx)

    metrics = {}

    # ---- VWEHX main (10m) ----
    res, nav_s, nav_b, pos, sub_cal, sig_dict, exits, hold_share, best_exit_pair = run_instrument(
        "vwehx", vwehx, cal, cash_ret, n_months=10, cost=0.001, lag=1, is_fund=True, prefix=""
    )
    metrics.update(res)

    # p.shift
    actual_stat = metrics["x.cagr_pp"] - metrics["x.dd_worse_pp"]
    metrics["p.shift"] = shift_pvalue(sig_dict, vwehx, cal, cash_ret, 0.001, 1, sub_cal, actual_stat)

    # @cost2x
    bt2x = backtest(vwehx, cal, cash_ret, n_months=10, cost=0.002, lag=1)
    m2x = metrics_pair(bt2x["nav_s"], bt2x["nav_b"])
    metrics["x.cagr_pp@cost2x"] = m2x["x.cagr_pp"]
    metrics["x.dd_worse_pp@cost2x"] = m2x["x.dd_worse_pp"]
    metrics["s.cagr@cost2x"] = m2x["s.cagr"]
    metrics["s.maxdd@cost2x"] = m2x["s.maxdd"]

    # @late: same window (1980-11-03), benchmark unchanged.
    # 1980-10-31 decision's exec (lag=6 days after) is the free trade.
    _first_dec = pd.Timestamp("1980-10-31")
    _after_first = cal[cal > _first_dec]
    _late_free = _after_first[6 - 1]  # 6th trading day after 1980-10-31
    bt_late = backtest(vwehx, cal, cash_ret, n_months=10, cost=0.001, lag=6,
                       start_date="1980-11-03", free_exec_date=_late_free)
    m_late = metrics_pair(bt_late["nav_s"], bt_late["nav_b"])
    metrics["x.cagr_pp@late"] = m_late["x.cagr_pp"]
    metrics["x.dd_worse_pp@late"] = m_late["x.dd_worse_pp"]
    metrics["s.cagr@late"] = m_late["s.cagr"]
    metrics["s.maxdd@late"] = m_late["s.maxdd"]

    # ---- segments: to2000, from2001 ----
    # PLAN §5: compute full window nav, then extract; normalize from prev trading day's value
    seg_to2000_s = _extract_segment(nav_s, cal, None, "2000-12-31")
    seg_to2000_b = _extract_segment(nav_b, cal, None, "2000-12-31")
    if len(seg_to2000_s) > 1:
        metrics["e.cagr_pp.to2000"] = (cagr(seg_to2000_s) - cagr(seg_to2000_b)) * 100
        metrics["e.dd_worse_pp.to2000"] = (abs(maxdd(seg_to2000_s)) - abs(maxdd(seg_to2000_b))) * 100
    else:
        metrics["e.cagr_pp.to2000"] = float("nan")
        metrics["e.dd_worse_pp.to2000"] = float("nan")

    seg_from2001_s = _extract_segment(nav_s, cal, "2001-01-01", None)
    seg_from2001_b = _extract_segment(nav_b, cal, "2001-01-01", None)
    if len(seg_from2001_s) > 1:
        metrics["e.cagr_pp.from2001"] = (cagr(seg_from2001_s) - cagr(seg_from2001_b)) * 100
        metrics["e.dd_worse_pp.from2001"] = (abs(maxdd(seg_from2001_s)) - abs(maxdd(seg_from2001_b))) * 100
    else:
        metrics["e.cagr_pp.from2001"] = float("nan")
        metrics["e.dd_worse_pp.from2001"] = float("nan")

    # no_best_exit: use best_exit_pair directly
    if best_exit_pair is not None:
        ex_start, ex_end = best_exit_pair
        sig_no_best = dict(sig_dict)
        me_all = month_ends(cal)
        for d in me_all:
            if d >= ex_start and d <= ex_end:
                sig_no_best[d] = 1
        bt_nb = _backtest_with_signal(sig_no_best, vwehx, cal, cash_ret, 0.001, 1, sub_cal)
        m_nb = metrics_pair(bt_nb["nav_s"], bt_nb["nav_b"])
        metrics["e.cagr_pp.no_best_exit"] = m_nb["x.cagr_pp"]
        metrics["e.dd_worse_pp.no_best_exit"] = m_nb["x.dd_worse_pp"]

    # ---- HYG ----
    hyg_cal = pd.DatetimeIndex(sorted(hyg.index))
    # HYG uses VWEHX calendar? No, HYG has its own trading days. Use vwehx cal but fill HYG prices.
    # PLAN: "交易日历就是 vwehx.json 的全部日期" - so we always use VWEHX calendar.
    res_hyg, nav_s_hyg, nav_b_hyg, pos_hyg, sub_cal_hyg, sig_dict_hyg, exits_hyg, hold_share_hyg, best_exit_pair_hyg = run_instrument(
        "hyg", hyg, cal, cash_ret, n_months=10, cost=0.001, lag=1, is_fund=False, prefix="e.hyg.",
        price_start=hyg.index[0]
    )
    metrics["e.hyg.s.cagr"] = res_hyg["e.hyg.s.cagr"]
    metrics["e.hyg.s.maxdd"] = res_hyg["e.hyg.s.maxdd"]
    metrics["e.hyg.b.cagr"] = res_hyg["e.hyg.b.cagr"]
    metrics["e.hyg.b.maxdd"] = res_hyg["e.hyg.b.maxdd"]
    metrics["e.hyg.exits"] = res_hyg["e.hyg.e.exits"]
    metrics["e.hyg.hold_share"] = res_hyg["e.hyg.e.hold_share"]
    metrics["e.hyg.best_exit_year"] = res_hyg.get("e.hyg.e.best_exit_year")
    metrics["e.cagr_pp.hyg"] = res_hyg["e.hyg.x.cagr_pp"]
    metrics["e.dd_worse_pp.hyg"] = res_hyg["e.hyg.x.dd_worse_pp"]

    # HYG constant-weight
    k_hyg = constant_weight_bt(hyg, cal, cash_ret, hold_share_hyg, cost=0.001,
                                is_fund=False, sub_cal=sub_cal_hyg, lag=1)
    metrics["e.hyg.level.cagr"] = cagr(k_hyg["nav_k"])
    metrics["e.hyg.level.maxdd"] = maxdd(k_hyg["nav_k"])

    # HYG from2010: extract from full HYG nav
    seg_hyg2010_s = _extract_segment(nav_s_hyg, cal, "2010-01-01", None)
    seg_hyg2010_b = _extract_segment(nav_b_hyg, cal, "2010-01-01", None)
    if len(seg_hyg2010_s) > 1:
        metrics["e.cagr_pp.hyg.from2010"] = (cagr(seg_hyg2010_s) - cagr(seg_hyg2010_b)) * 100
        metrics["e.dd_worse_pp.hyg.from2010"] = (abs(maxdd(seg_hyg2010_s)) - abs(maxdd(seg_hyg2010_b))) * 100
    else:
        metrics["e.cagr_pp.hyg.from2010"] = float("nan")
        metrics["e.dd_worse_pp.hyg.from2010"] = float("nan")

    # HYG no_best_exit
    if best_exit_pair_hyg is not None:
        if True:
            sig_hyg_nb = dict(sig_dict_hyg)
            ex_start, ex_end = best_exit_pair_hyg
            me_all = month_ends(cal)
            for d in me_all:
                if d >= ex_start and d <= ex_end:
                    sig_hyg_nb[d] = 1
            bt_hyg_nb = _backtest_with_signal(sig_hyg_nb, hyg, cal, cash_ret, 0.001, 1, sub_cal_hyg)
            m_hyg_nb = metrics_pair(bt_hyg_nb["nav_s"], bt_hyg_nb["nav_b"])
            metrics["e.cagr_pp.hyg.no_best_exit"] = m_hyg_nb["x.cagr_pp"]
            metrics["e.dd_worse_pp.hyg.no_best_exit"] = m_hyg_nb["x.dd_worse_pp"]

    # ---- JNK ----
    res_jnk, *_ = run_instrument("jnk", jnk, cal, cash_ret, n_months=10, cost=0.001, lag=1,
                                  is_fund=False, prefix="_jnk.", price_start=jnk.index[0])
    metrics["e.cagr_pp.jnk"] = res_jnk["_jnk.x.cagr_pp"]
    metrics["e.dd_worse_pp.jnk"] = res_jnk["_jnk.x.dd_worse_pp"]

    # ---- PRHYX ----
    res_prhyx, *_ = run_instrument("prhyx", prhyx, cal, cash_ret, n_months=10, cost=0.001, lag=1,
                                    is_fund=True, prefix="_prhyx.", price_start=prhyx.index[0])
    metrics["e.cagr_pp.prhyx"] = res_prhyx["_prhyx.x.cagr_pp"]
    metrics["e.dd_worse_pp.prhyx"] = res_prhyx["_prhyx.x.dd_worse_pp"]

    # ---- m6, m12 (fund) ----
    for nm in [6, 12]:
        tag = f"m{nm}"
        bt_m = backtest(vwehx, cal, cash_ret, n_months=nm, cost=0.001, lag=1)
        m_m = metrics_pair(bt_m["nav_s"], bt_m["nav_b"])
        metrics[f"e.cagr_pp.{tag}"] = m_m["x.cagr_pp"]
        metrics[f"e.dd_worse_pp.{tag}"] = m_m["x.dd_worse_pp"]
        # HYG m6/m12
        bt_hm = backtest(hyg, cal, cash_ret, n_months=nm, cost=0.001, lag=1,
                         price_start=hyg.index[0])
        m_hm = metrics_pair(bt_hm["nav_s"], bt_hm["nav_b"])
        metrics[f"e.cagr_pp.hyg.{tag}"] = m_hm["x.cagr_pp"]
        metrics[f"e.dd_worse_pp.hyg.{tag}"] = m_hm["x.dd_worse_pp"]

    # ---- Six downturns ----
    for seg, (s_str, e_str) in DOWNTURNS.items():
        metrics[f"e.s_maxdd.{seg}"] = segment_maxdd(nav_s, s_str, e_str)
        metrics[f"e.b_maxdd.{seg}"] = segment_maxdd(nav_b, s_str, e_str)

    # ---- Autocorrelation ----
    # Monthly returns for fund and HYG over period where both have data
    # Use VWEHX calendar; take month-end prices for both
    me_all = month_ends(cal)
    px_fund_me = vwehx.reindex(me_all).ffill().dropna()
    px_hyg_me = hyg.reindex(me_all).ffill().dropna()
    common_me = px_fund_me.index.intersection(px_hyg_me.index)
    # restrict to periods where both exist: HYG starts 2007-04-11
    common_me = common_me[common_me <= pd.Timestamp("2026-11-30")]
    # monthly returns: skip first month (only starting point)
    r_fund = px_fund_me.reindex(common_me).pct_change().dropna()
    r_hyg = px_hyg_me.reindex(common_me).pct_change().dropna()
    # align
    idx = r_fund.index.intersection(r_hyg.index)
    r_fund = r_fund.reindex(idx)
    r_hyg = r_hyg.reindex(idx)
    metrics["e.ac1.fund"] = float(r_fund.autocorr(lag=1))
    metrics["e.ac1.hyg"] = float(r_hyg.autocorr(lag=1))

    # ---- nav.csv ----
    nav_df = nav_s.reset_index()
    nav_df.columns = ["date", "nav"]
    nav_df["date"] = nav_df["date"].dt.strftime("%Y-%m-%d")
    nav_csv = out.parent / "nav.csv"
    nav_df.to_csv(nav_csv, index=False)

    out.write_text(json.dumps(metrics, indent=2))


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]))
