#!/usr/bin/env python3
"""
L-150 replicate.py – independent second implementation of the profit-cycle backtest.
Run from repo root:
    research-py/.venv/bin/python -I docs/research/profit-cycle-cn-2026-12-16/replicate.py

Does NOT import run.py. Reads inputs.json, computes all required statistics,
writes replicate-results.json, then compares field-by-field to results.json.
"""

import bisect
import hashlib
import json
import math
import os
import sys
from datetime import date as Date

# ─── 0. Paths ────────────────────────────────────────────────────────────────
_THIS = os.path.abspath(__file__)
STUDY = os.path.dirname(_THIS)
INPUTS_PATH = os.path.join(STUDY, "inputs.json")
RESULTS_PATH = os.path.join(STUDY, "results.json")
OUT_PATH = os.path.join(STUDY, "replicate-results.json")

EXPECTED_SHA256 = "e0de16397b8088fbaa6cbe236a2973ab3c9db892712738cc05cf5faf076565fb"

# ─── 1. Load and verify ──────────────────────────────────────────────────────
with open(INPUTS_PATH, "rb") as f:
    _raw = f.read()
_sha = hashlib.sha256(_raw).hexdigest()
assert _sha == EXPECTED_SHA256, f"SHA mismatch: {_sha}"
_inp = json.loads(_raw.decode())
_series = _inp["series"]


def _load(key):
    s = _series[key]
    return [dict(zip(s["fields"], row)) for row in s["rows"]]


# ─── 2. Data structures ──────────────────────────────────────────────────────

# H00300 trading calendar (excluding 2018-06-18 per SPEC)
_EXCL = "2018-06-18"
_h300_rows = _load("idx_H00300")
all_tdays = sorted(r["date"] for r in _h300_rows if r["date"] != _EXCL)
_td_idx = {d: i for i, d in enumerate(all_tdays)}
_h300_close = {r["date"]: r["close"] for r in _h300_rows if r["date"] != _EXCL}

# H00300 daily log-price returns
h300_ret = {}
for _i in range(1, len(all_tdays)):
    _c, _p = all_tdays[_i], all_tdays[_i - 1]
    h300_ret[_c] = _h300_close[_c] / _h300_close[_p] - 1

# Shibor
_shibor_rows = _load("shibor_3m")
_shibor_map = {r["date"]: r["rate_pct"] for r in _shibor_rows if r["rate_pct"] is not None}
_shibor_dates = sorted(_shibor_map)


def cash_rate(d: str) -> float:
    """Daily cash rate for return day d.
    CLARIFY-1：「前一个有值日」按 L-082 的已核对口径——取前一个交易日当天（含）最近一次公布的 3 个月 Shibor
    （调休工作日只公布 Shibor、不开市时，该值从下一个交易日之后才用上）。
    """
    if d < "2006-10-09":
        return (1.71 if d <= "2006-08-18" else 1.80) / 100.0 / 252.0
    prev_td = all_tdays[_td_idx[d] - 1]
    idx = bisect.bisect_right(_shibor_dates, prev_td) - 1
    if idx < 0:  # 前一个交易日还没有 Shibor（2006-10-09）：沿用定期存款利率
        return 1.80 / 100.0 / 252.0
    return _shibor_map[_shibor_dates[idx]] / 100.0 / 252.0


# PPI (monthly, 'YYYY-MM' -> ppi_yoy)
ppi_map = {r["month"]: r["ppi_yoy"] for r in _load("ppi_em")}

# legu PE (monthly last TD, 'YYYY-MM' -> pe_ttm)
lge_month = {}
for r in _load("lg_pe_csi300"):
    lge_month[r["date"][:7]] = r["pe_ttm"]

# 000300 price index (daily)
c300_map = {r["date"]: r["close"] for r in _load("csi_000300")}

# money_sina (M1 yoy corrections per L-082 SPEC)
_M1_FIX = {"2018-06": 6.6, "2019-02": 2.0, "2022-12": 3.7}
money_map = {}  # 'YYYY-MM' -> (m1_yoy, m2_yoy)
for r in _load("money_sina"):
    m = r["month"]
    m1y = _M1_FIX.get(m, r["m1_yoy"])
    money_map[m] = (m1y, r["m2_yoy"])

# ─── 3. Helpers ──────────────────────────────────────────────────────────────

def add_months(ym: str, n: int) -> str:
    y, mo = int(ym[:4]), int(ym[5:7])
    tot = (y - 1) * 12 + (mo - 1) + n
    return f"{tot // 12 + 1:04d}-{tot % 12 + 1:02d}"


# ─── 4. Decision days ────────────────────────────────────────────────────────

_month_last: dict = {}
for _d in all_tdays:
    _ym = _d[:7]
    if _ym not in _month_last or _d > _month_last[_ym]:
        _month_last[_ym] = _d

all_dec_days = sorted(_month_last.values())
_dec_pos = {dd: i for i, dd in enumerate(all_dec_days)}  # decision day -> index

# ─── 5. EPS and growth rate ──────────────────────────────────────────────────

_eps_cache: dict = {}


def eps_at(dd: str):
    """EPS at decision day dd. None if data unavailable."""
    if dd not in _eps_cache:
        ym = dd[:7]
        pe = lge_month.get(ym)
        cl = c300_map.get(dd)
        _eps_cache[dd] = (cl / pe) if (pe and pe != 0 and cl is not None) else None
    return _eps_cache[dd]


def g_at(dec_idx: int):
    """EPS yoy growth for decision at index dec_idx in all_dec_days. None if unavailable."""
    if dec_idx < 12:
        return None
    dd = all_dec_days[dec_idx]
    dd12 = all_dec_days[dec_idx - 12]
    e0 = eps_at(dd)
    e12 = eps_at(dd12)
    if e0 is None or e12 is None or e12 == 0:
        return None
    return e0 / e12 - 1


# ─── 6. Signal functions ─────────────────────────────────────────────────────

def dppi6(dd: str):
    """ΔPPI6(t) = ppi_yoy(t-1) - ppi_yoy(t-7). None if data missing."""
    ym = dd[:7]
    p1 = ppi_map.get(add_months(ym, -1))
    p7 = ppi_map.get(add_months(ym, -7))
    return None if (p1 is None or p7 is None) else (p1 - p7)


def g_lag1(dd: str):
    """g(t-1): EPS growth for the previous decision month. None if unavailable."""
    idx = _dec_pos.get(dd)
    if idx is None or idx < 1:
        return None
    return g_at(idx - 1)


def sc_d6(dd: str):
    """M1-M2 scissors-gap 6-month change SC(t-1) - SC(t-7). None if unavailable."""
    ym = dd[:7]
    m1 = money_map.get(add_months(ym, -1))
    m7 = money_map.get(add_months(ym, -7))
    if m1 is None or m7 is None:
        return None
    m1y1, m2y1 = m1
    m1y7, m2y7 = m7
    if any(x is None for x in (m1y1, m2y1, m1y7, m2y7)):
        return None
    return (m1y1 - m2y1) - (m1y7 - m2y7)


# position functions ─ return 0.5 or 1.0
def pos_c1(dd: str) -> float:
    dp = dppi6(dd)
    gl = g_lag1(dd)
    if dp is None or gl is None:
        return 1.0
    return 0.5 if (dp < 0 and gl < 0) else 1.0


def pos_e1(dd: str) -> float:
    dp = dppi6(dd)
    return 1.0 if dp is None else (0.5 if dp < 0 else 1.0)


def pos_e2(dd: str) -> float:
    gl = g_lag1(dd)
    return 1.0 if gl is None else (0.5 if gl < 0 else 1.0)


def pos_e7(dd: str) -> float:
    if pos_c1(dd) != 0.5:
        return 1.0
    sc = sc_d6(dd)
    if sc is None:
        return 1.0
    return 0.5 if sc < 0 else 1.0


# ─── 7. Portfolio simulation ─────────────────────────────────────────────────

def simulate(
    ret_days: list,
    pos_seq: list,      # [(decision_day, position), ...] ordered
    kappa: float = 0.001,
    ret_data: dict = None,
    is_H: bool = False,
    is_Bavg: bool = False,
    bavg_pos: float = None,
):
    """
    Simulate portfolio.

    For each return day s, the position is set by the most recent decision day
    d_t STRICTLY BEFORE s (per SPEC: "作用于 d_t 之后到 d_{t+1}（含）").
    Cost κ·|e_t − e_{t−1}| charged on the first return day of each period.
    e_{−1} = 1.

    Returns (nav_list, dr, dc):
      nav_list[0] = 1.0, nav_list[i] = NAV after ret_days[i-1]
      dr[i] = daily return for ret_days[i]
      dc[i] = daily cash rate for ret_days[i]
    """
    if ret_data is None:
        ret_data = h300_ret

    p_days = [dd for dd, _ in pos_seq]
    p_vals = [v for _, v in pos_seq]

    nav = 1.0
    nav_list = [1.0]
    dr = []
    dc = []

    prev_e = 1.0          # e_{-1} = 1
    prev_dec_dd = None    # last decision period we've entered

    for s in ret_days:
        # Most recent decision day STRICTLY BEFORE s
        bi = bisect.bisect_left(p_days, s) - 1
        if bi < 0:
            curr_dd, curr_e = None, 1.0
        else:
            curr_dd = p_days[bi]
            curr_e = p_vals[bi]

        if is_H:
            curr_e = 1.0
        elif is_Bavg:
            curr_e = bavg_pos

        new_period = (curr_dd != prev_dec_dd)

        R = ret_data.get(s, 0.0)
        c = cash_rate(s)

        if is_H or is_Bavg:
            cost = 0.0
        elif new_period:
            cost = kappa * abs(curr_e - prev_e)
        else:
            cost = 0.0

        r = curr_e * R + (1.0 - curr_e) * c - cost
        nav *= (1.0 + r)
        nav_list.append(nav)
        dr.append(r)
        dc.append(c)

        if new_period:
            prev_e = curr_e
        prev_dec_dd = curr_dd

    return nav_list, dr, dc


# ─── 8. Statistics ───────────────────────────────────────────────────────────

def cal_days(first_ret: str, last_ret: str) -> int:
    """Calendar days from trading day before first_ret to last_ret."""
    idx = _td_idx[first_ret]
    day_before = all_tdays[idx - 1]
    return (Date.fromisoformat(last_ret) - Date.fromisoformat(day_before)).days


def compute_stats(nav_list: list, dr: list, dc: list, D: int) -> dict:
    """CAGR, MDD (negative fraction), Sharpe from simulation."""
    nav_end = nav_list[-1]
    cagr = nav_end ** (365.25 / D) - 1.0

    peak = nav_list[0]
    mdd = 0.0
    for v in nav_list:
        if v > peak:
            peak = v
        dd = (peak - v) / peak
        if dd > mdd:
            mdd = dd
    mdd = -mdd  # store as negative fraction

    excess = [r - c for r, c in zip(dr, dc)]
    n = len(excess)
    mu = sum(excess) / n
    var = sum((x - mu) ** 2 for x in excess) / (n - 1)
    sharpe = mu / math.sqrt(var) * math.sqrt(252) if var > 0 else float("nan")

    return {"cagr": cagr, "mdd": mdd, "sharpe": sharpe, "nav_end": nav_end, "D": D}


def run_strategy(ret_days, pos_seq, kappa=0.001, ret_data=None,
                 is_H=False, is_Bavg=False, bavg_pos=None, D=None):
    nav, dr, dc = simulate(ret_days, pos_seq, kappa=kappa, ret_data=ret_data,
                           is_H=is_H, is_Bavg=is_Bavg, bavg_pos=bavg_pos)
    if D is None:
        D = cal_days(ret_days[0], ret_days[-1])
    return compute_stats(nav, dr, dc, D), nav, dr, dc


def score_pp(c_stats, h_stats):
    """score = ΔCAGR + ΔMDD in percentage points."""
    dcagr = (c_stats["cagr"] - h_stats["cagr"]) * 100.0
    dmdd = (c_stats["mdd"] - h_stats["mdd"]) * 100.0
    return dcagr + dmdd, dcagr, dmdd


# ─── 9. Main window ──────────────────────────────────────────────────────────

WIN_S = "2006-09-01"
WIN_E = "2023-10-31"
HALF1_E = "2015-03-31"
HALF2_S = "2015-04-01"

win_ret_days = [d for d in all_tdays if WIN_S <= d <= WIN_E]

# First decision: last decision day before WIN_S
_fd = next(dd for dd in reversed(all_dec_days) if dd < WIN_S)
assert _fd == "2006-08-31", f"first_dec={_fd}"

# Decision days covering the main window.
# The last applicable decision is the one for September 2023 (last TD of Sep 2023),
# which applies to October 2023 returns. The October 2023 decision day (WIN_E = 2023-10-31)
# applies only to returns AFTER WIN_E, so it is excluded (use < WIN_E).
win_decs = [dd for dd in all_dec_days if _fd <= dd < WIN_E]

# C1 positions
c1_pos_seq = [(dd, pos_c1(dd)) for dd in win_decs]
c1_dict = dict(c1_pos_seq)

# Count stats
half_months_count = sum(1 for _, p in c1_pos_seq if p == 0.5)
switches_count = sum(
    1 for i in range(1, len(c1_pos_seq))
    if c1_pos_seq[i][1] != c1_pos_seq[i - 1][1]
)
n_decisions = len(c1_pos_seq)

# Daily positions for average
_p_days = [dd for dd, _ in c1_pos_seq]
_p_vals = [v for _, v in c1_pos_seq]

def _daily_pos(s):
    bi = bisect.bisect_left(_p_days, s) - 1
    return _p_vals[bi] if bi >= 0 else 1.0

avg_pos = sum(_daily_pos(s) for s in win_ret_days) / len(win_ret_days)

D_main = cal_days(WIN_S, WIN_E)

# Simulate C1
c1_stats, c1_nav, c1_dr, c1_dc = run_strategy(win_ret_days, c1_pos_seq, D=D_main)
# Simulate H
h_stats, h_nav, h_dr, h_dc = run_strategy(win_ret_days, c1_pos_seq, is_H=True, D=D_main)
# Simulate Bavg
bavg_stats, _, _, _ = run_strategy(win_ret_days, c1_pos_seq, is_Bavg=True,
                                   bavg_pos=avg_pos, D=D_main)

main_score, main_dcagr, main_dmdd = score_pp(c1_stats, h_stats)
bavg_score, _, _ = score_pp(bavg_stats, h_stats)

O1 = main_score > 0
O2 = c1_stats["cagr"] >= h_stats["cagr"] - 0.01
O3 = main_score > bavg_score

# ─── 10. R1: two halves ──────────────────────────────────────────────────────

half1_days = [d for d in win_ret_days if d <= HALF1_E]
half2_days = [d for d in win_ret_days if d >= HALF2_S]

D_h1 = cal_days(WIN_S, HALF1_E)
D_h2 = cal_days(HALF2_S, WIN_E)

# C1 returns over each half (same daily return sequence, just cut)
n1 = len(half1_days)
c1_dr_h1, c1_dc_h1 = c1_dr[:n1], c1_dc[:n1]
c1_dr_h2, c1_dc_h2 = c1_dr[n1:], c1_dc[n1:]
h_dr_h1, h_dc_h1 = h_dr[:n1], h_dc[:n1]
h_dr_h2, h_dc_h2 = h_dr[n1:], h_dc[n1:]


def nav_from_dr(dr_list):
    nav = [1.0]
    for r in dr_list:
        nav.append(nav[-1] * (1.0 + r))
    return nav


c1_nav_h1 = nav_from_dr(c1_dr_h1)
c1_nav_h2 = nav_from_dr(c1_dr_h2)
h_nav_h1 = nav_from_dr(h_dr_h1)
h_nav_h2 = nav_from_dr(h_dr_h2)

r1_halves = []
for (nav_c, dr_c, dc_c, nav_h, dr_h, dc_h, D_half) in [
    (c1_nav_h1, c1_dr_h1, c1_dc_h1, h_nav_h1, h_dr_h1, h_dc_h1, D_h1),
    (c1_nav_h2, c1_dr_h2, c1_dc_h2, h_nav_h2, h_dr_h2, h_dc_h2, D_h2),
]:
    cs = compute_stats(nav_c, dr_c, dc_c, D_half)
    hs = compute_stats(nav_h, dr_h, dc_h, D_half)
    sc, dc_pp, dm_pp = score_pp(cs, hs)
    ok = sc > 0 and cs["cagr"] >= hs["cagr"] - 0.02
    r1_halves.append({
        "C": cs, "H": hs, "score": sc, "dCAGR_pp": dc_pp, "dMDD_pp": dm_pp, "ok": ok
    })

R1 = all(h["ok"] for h in r1_halves)

# ─── 11. R2: lag by one month ────────────────────────────────────────────────

# e'_t = e_{t-1}, first month takes e_{-1} = 1
c1_vals_only = [v for _, v in c1_pos_seq]
r2_vals = [1.0] + c1_vals_only[:-1]  # shift right by 1
r2_pos_seq = [(dd, r2_vals[i]) for i, (dd, _) in enumerate(c1_pos_seq)]

r2_stats, _, _, _ = run_strategy(win_ret_days, r2_pos_seq, D=D_main)
r2_score, r2_dcagr, _ = score_pp(r2_stats, h_stats)
R2 = r2_score > 0 and r2_stats["cagr"] >= h_stats["cagr"] - 0.01

# ─── 12. R5: cost 0.2% ───────────────────────────────────────────────────────

r5_stats, _, _, _ = run_strategy(win_ret_days, c1_pos_seq, kappa=0.002, D=D_main)
r5_score, r5_dcagr, _ = score_pp(r5_stats, h_stats)
R5 = r5_score > 0 and r5_stats["cagr"] >= h_stats["cagr"] - 0.01

# ─── 13. R4: drop best crisis segment ────────────────────────────────────────

def find_crisis_segments(nav_list, ret_days_list, threshold=0.20):
    """
    Find crisis segments where H drawdown >= threshold.
    Returns list of dicts: peak_rd_idx, trough_rd_idx, peak_date, trough_date,
                           peak_nav, trough_nav.
    nav_list[i+1] = NAV after ret_days_list[i].
    """
    segs = []
    running_peak = nav_list[0]
    peak_rd_idx = None   # index into ret_days_list; None = before window
    trough_rd_idx = None
    trough_nav = nav_list[0]
    in_dd = False

    for i in range(1, len(nav_list)):
        v = nav_list[i]
        rd_idx = i - 1  # index into ret_days_list

        if v >= running_peak:
            if in_dd:
                dd_frac = (running_peak - trough_nav) / running_peak
                if dd_frac >= threshold:
                    segs.append({
                        "peak_rd_idx": peak_rd_idx,
                        "trough_rd_idx": trough_rd_idx,
                        "peak_date": ret_days_list[peak_rd_idx],
                        "trough_date": ret_days_list[trough_rd_idx],
                        "peak_nav": running_peak,
                        "trough_nav": trough_nav,
                    })
                in_dd = False
            running_peak = v
            peak_rd_idx = rd_idx
            trough_nav = v
            trough_rd_idx = rd_idx
        else:
            if not in_dd:
                in_dd = True
                trough_nav = v
                trough_rd_idx = rd_idx
            elif v < trough_nav:
                trough_nav = v
                trough_rd_idx = rd_idx

    if in_dd:
        dd_frac = (running_peak - trough_nav) / running_peak
        if dd_frac >= threshold and peak_rd_idx is not None:
            segs.append({
                "peak_rd_idx": peak_rd_idx,
                "trough_rd_idx": trough_rd_idx,
                "peak_date": ret_days_list[peak_rd_idx],
                "trough_date": ret_days_list[trough_rd_idx],
                "peak_nav": running_peak,
                "trough_nav": trough_nav,
            })

    return segs


# Compute H's NAV index -> ret_day index mapping
_rd_idx_map = {d: i for i, d in enumerate(win_ret_days)}

crisis_segs = find_crisis_segments(h_nav, win_ret_days, threshold=0.20)

# For each segment, compute defensive contribution and C/H segment returns
episodes = []
for seg in crisis_segs:
    p_ri = seg["peak_rd_idx"]
    t_ri = seg["trough_rd_idx"]
    # NAV at peak: h_nav[p_ri+1] (after peak_date), C_nav[p_ri+1]
    h_peak_nav = h_nav[p_ri + 1]
    h_trough_nav = h_nav[t_ri + 1]
    c_peak_nav = c1_nav[p_ri + 1]
    c_trough_nav = c1_nav[t_ri + 1]
    h_ret = h_trough_nav / h_peak_nav - 1.0
    c_ret = c_trough_nav / c_peak_nav - 1.0
    contrib = math.log(c_trough_nav / c_peak_nav) - math.log(h_trough_nav / h_peak_nav)
    episodes.append({
        "peak": seg["peak_date"],
        "trough": seg["trough_date"],
        "H_ret": h_ret,
        "C_ret": c_ret,
        "contrib_log": contrib,
        "peak_rd_idx": p_ri,
        "trough_rd_idx": t_ri,
    })

# Best defended segment
best_ep = max(episodes, key=lambda e: e["contrib_log"])

# Delete (peak_date, trough_date] from return days
p_ri = best_ep["peak_rd_idx"]
t_ri = best_ep["trough_rd_idx"]
kept_ret_days = win_ret_days[:p_ri + 1] + win_ret_days[t_ri + 1:]

# Adjusted calendar days
seg_cal_days = (
    Date.fromisoformat(best_ep["trough"]) - Date.fromisoformat(best_ep["peak"])
).days
D_r4 = D_main - seg_cal_days

# SPEC: "日收益在 C、H 两条序列里同时删除，前后拼接"
# Delete the daily returns for the segment and concatenate; recompute NAV from the
# concatenated return sequences starting at 1. This avoids a phantom cost at the
# junction that would arise from re-simulation.
c_dr_r4 = c1_dr[:p_ri + 1] + c1_dr[t_ri + 1:]
c_dc_r4 = c1_dc[:p_ri + 1] + c1_dc[t_ri + 1:]
h_dr_r4 = h_dr[:p_ri + 1] + h_dr[t_ri + 1:]
h_dc_r4 = h_dc[:p_ri + 1] + h_dc[t_ri + 1:]

r4_c_stats = compute_stats(nav_from_dr(c_dr_r4), c_dr_r4, c_dc_r4, D_r4)
r4_h_stats = compute_stats(nav_from_dr(h_dr_r4), h_dr_r4, h_dc_r4, D_r4)
r4_score, _, _ = score_pp(r4_c_stats, r4_h_stats)
R4 = r4_score > 0

# ─── 14. R3: circular-shift placebo ──────────────────────────────────────────

N = n_decisions  # 206
c1_vals = [v for _, v in c1_pos_seq]
c1_ddays = [dd for dd, _ in c1_pos_seq]

K_shifts = N - 24 + 1  # k = 12 .. N-12; number of shifts = N-24+1 = 183

r3_scores = []
for k in range(12, N - 11):  # k from 12 to N-12 inclusive (N-12 when k<N-12 is ok)
    shifted_vals = [c1_vals[(i + k) % N] for i in range(N)]
    shifted_seq = list(zip(c1_ddays, shifted_vals))
    s_stats, _, _, _ = run_strategy(win_ret_days, shifted_seq, D=D_main)
    sc, _, _ = score_pp(s_stats, h_stats)
    r3_scores.append(sc)

K = len(r3_scores)
n_ge = sum(1 for sc in r3_scores if sc >= main_score)
p_raw = (1 + n_ge) / (K + 1)

# ─── 15. Explorations ────────────────────────────────────────────────────────

def run_exploration(sig_func):
    """Run exploration with signal function. Returns (C stats, H stats, score)."""
    pos_seq = [(dd, sig_func(dd)) for dd in win_decs]
    cs, _, _, _ = run_strategy(win_ret_days, pos_seq, D=D_main)
    hs, _, _, _ = run_strategy(win_ret_days, pos_seq, is_H=True, D=D_main)
    sc, _, _ = score_pp(cs, hs)
    return cs, hs, sc


e1_cs, e1_hs, e1_score = run_exploration(pos_e1)
e2_cs, e2_hs, e2_score = run_exploration(pos_e2)
e7_cs, e7_hs, e7_score = run_exploration(pos_e7)

# ─── 16. Collect results ─────────────────────────────────────────────────────

result = {
    "sha_ok": True,
    "n_decisions": n_decisions,
    "half_months": half_months_count,
    "switches": switches_count,
    "avg_pos": avg_pos,
    "D_main": D_main,
    "C": {
        "cagr": c1_stats["cagr"],
        "mdd": c1_stats["mdd"],
        "sharpe": c1_stats["sharpe"],
    },
    "H": {
        "cagr": h_stats["cagr"],
        "mdd": h_stats["mdd"],
        "sharpe": h_stats["sharpe"],
    },
    "Bavg": {
        "cagr": bavg_stats["cagr"],
        "mdd": bavg_stats["mdd"],
        "sharpe": bavg_stats["sharpe"],
    },
    "score": main_score,
    "dCAGR_pp": main_dcagr,
    "dMDD_pp": main_dmdd,
    "score_Bavg": bavg_score,
    "O1": O1, "O2": O2, "O3": O3,
    "R1_halves": [
        {"score": r1_halves[0]["score"], "dCAGR_pp": r1_halves[0]["dCAGR_pp"]},
        {"score": r1_halves[1]["score"], "dCAGR_pp": r1_halves[1]["dCAGR_pp"]},
    ],
    "R1": R1,
    "R2_lag": {"score": r2_score, "dCAGR_pp": r2_dcagr},
    "R2": R2,
    "R5_cost": {"score": r5_score, "dCAGR_pp": r5_dcagr},
    "R5": R5,
    "R4_drop_best": {
        "score": r4_score,
        "dropped_peak": best_ep["peak"],
        "dropped_trough": best_ep["trough"],
    },
    "R4": R4,
    "R3_placebo": {
        "K": K,
        "S0": main_score,
        "n_ge": n_ge,
        "p_raw": p_raw,
    },
    "episodes": [
        {
            "peak": ep["peak"],
            "trough": ep["trough"],
            "H_ret": ep["H_ret"],
            "C_ret": ep["C_ret"],
            "contrib_log": ep["contrib_log"],
        }
        for ep in episodes
    ],
    "E1_ppi_only": {"cagr": e1_cs["cagr"], "mdd": e1_cs["mdd"], "score": e1_score},
    "E2_eps_only": {"cagr": e2_cs["cagr"], "mdd": e2_cs["mdd"], "score": e2_score},
    "E7_and_m1m2": {"cagr": e7_cs["cagr"], "mdd": e7_cs["mdd"], "score": e7_score},
}

# ─── 17. Compare with results.json ───────────────────────────────────────────

with open(RESULTS_PATH) as f:
    main_res = json.load(f)

c1_main = main_res["confirm"]["C1"]
exp_main = main_res["explore"]


def _get(d, path):
    """Get nested value. path is dot-separated or uses [i] for list."""
    for part in path.split("."):
        if part.startswith("[") and part.endswith("]"):
            d = d[int(part[1:-1])]
        elif isinstance(d, dict):
            d = d[part]
        else:
            return None
    return d


comparison_map = [
    # (field_label, replicate_value, main_path_in_c1_main)
    ("C.cagr",        c1_stats["cagr"],         "C.cagr"),
    ("C.mdd",         c1_stats["mdd"],           "C.mdd"),
    ("C.sharpe",      c1_stats["sharpe"],        "C.sharpe"),
    ("H.cagr",        h_stats["cagr"],           "H.cagr"),
    ("H.mdd",         h_stats["mdd"],            "H.mdd"),
    ("H.sharpe",      h_stats["sharpe"],         "H.sharpe"),
    ("Bavg.cagr",     bavg_stats["cagr"],        "Bavg.cagr"),
    ("Bavg.mdd",      bavg_stats["mdd"],         "Bavg.mdd"),
    ("Bavg.sharpe",   bavg_stats["sharpe"],      "Bavg.sharpe"),
    ("avg_pos",       avg_pos,                   "avg_pos"),
    ("half_months",   float(half_months_count),  "half_months"),
    ("switches",      float(switches_count),     "switches"),
    ("score",         main_score,                "score"),
    ("score_Bavg",    bavg_score,                "score_Bavg"),
    ("R1_halves[0].score",  r1_halves[0]["score"],  "R1_halves.[0].score"),
    ("R1_halves[0].dCAGR",  r1_halves[0]["dCAGR_pp"], "R1_halves.[0].dCAGR_pp"),
    ("R1_halves[1].score",  r1_halves[1]["score"],  "R1_halves.[1].score"),
    ("R1_halves[1].dCAGR",  r1_halves[1]["dCAGR_pp"], "R1_halves.[1].dCAGR_pp"),
    ("R2_lag.score",  r2_score,                  "R2_lag.score"),
    ("R5_cost.score", r5_score,                  "R5_cost.score"),
    ("R4_drop_best.score", r4_score,             "R4_drop_best.score"),
    ("R3_placebo.p_raw",   p_raw,                "R3_placebo.p_raw"),
]


def get_nested(d, dotpath):
    parts = dotpath.replace("[", ".").replace("]", "").split(".")
    for p in parts:
        if p == "":
            continue
        try:
            d = d[int(p)]
        except (ValueError, TypeError):
            d = d[p]
    return d


comparison = []
for field, rep_val, main_path in comparison_map:
    main_val = get_nested(c1_main, main_path)
    if main_val is None:
        continue
    abs_diff = abs(rep_val - float(main_val))
    comparison.append({
        "field": field,
        "replicate": rep_val,
        "main": float(main_val),
        "abs_diff": abs_diff,
    })

# Explorations
exp_cmp = [
    ("E1_ppi_only.score",  e1_score, exp_main["E1_ppi_only"]["score"]),
    ("E2_eps_only.score",  e2_score, exp_main["E2_eps_only"]["score"]),
    ("E7_and_m1m2.score",  e7_score, exp_main["E7_and_m1m2"]["score"]),
]
for field, rep_val, main_val in exp_cmp:
    if main_val is None:
        continue
    abs_diff = abs(rep_val - float(main_val))
    comparison.append({
        "field": field,
        "replicate": rep_val,
        "main": float(main_val),
        "abs_diff": abs_diff,
    })

max_diff = max(c["abs_diff"] for c in comparison)
large_diffs = [c for c in comparison if c["abs_diff"] > 1e-9]

# ─── 18. Write output ────────────────────────────────────────────────────────

output = {
    "replicate_results": result,
    "comparison": comparison,
    "max_abs_diff": max_diff,
    "large_diffs": large_diffs,
}

with open(OUT_PATH, "w") as f:
    json.dump(output, f, indent=2)

print(f"replicate-results.json written.")
print(f"max_abs_diff = {max_diff:.6e}")
if large_diffs:
    print(f"Fields with diff > 1e-9 ({len(large_diffs)}):")
    for d in sorted(large_diffs, key=lambda x: -x["abs_diff"]):
        print(f"  {d['field']}: replicate={d['replicate']:.10f}, main={d['main']:.10f}, diff={d['abs_diff']:.6e}")
else:
    print("All fields within 1e-9 tolerance.")

print()
print("=== C1 headline numbers ===")
print(f"  CAGR(C)   = {c1_stats['cagr']*100:.4f}%")
print(f"  CAGR(H)   = {h_stats['cagr']*100:.4f}%")
print(f"  MDD(C)    = {c1_stats['mdd']*100:.4f}%")
print(f"  MDD(H)    = {h_stats['mdd']*100:.4f}%")
print(f"  Sharpe(C) = {c1_stats['sharpe']:.4f}")
print(f"  score     = {main_score:.4f} pp")
print(f"  avg_pos   = {avg_pos:.4f}")
print(f"  half_mths = {half_months_count}, switches = {switches_count}")
print(f"  O1={O1}, O2={O2}, O3={O3}")
print(f"  R2={R2}, R3_p={p_raw:.4f}, R4={R4}, R5={R5}")
