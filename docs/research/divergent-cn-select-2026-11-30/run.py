#!/usr/bin/env python3
"""L-076 主实现：按同目录 SPEC.md（冻结提交见 LEDGER 行）计算确认候选 C1 / C2 与探索 E1–E10。

用法：python3 run.py   （只依赖 numpy / pandas；约 1 分钟）
输出：results.json
纪律：董监高信号只来自 signal-monthly.csv（build_signal.py 生成、随 SPEC 冻结）；收益只来自中证官网指数；
确认部分只用 ≤ 2023-10-31 的收益；不读 factorlab 任何数据。
"""
from __future__ import annotations

import csv
import hashlib
import json
from pathlib import Path

import warnings

import numpy as np
import pandas as pd

warnings.filterwarnings("ignore", category=DeprecationWarning)

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
L018 = ROOT / "docs/research/etf-volume-2026-11-25/inputs.json"
EXTRA = ROOT / "docs/research/etf-timing-lowvol-2026-11-29/inputs-extra.json"
ERP = ROOT / "public/data/equity-bond-spread.json"
CT = ROOT / "docs/research/insider-buyback-cn-2026-11-28/ct-monthly.csv"
SIGNAL = HERE / "signal-monthly.csv"

RF_Y = 0.015
FEE_Y = 0.002
COST = 0.001
CUT = "2023-10-31"
H1_END = "2016-08-31"
NEUTRAL_START, NEUTRAL_END = "2015-07-01", "2016-06-30"
SECTORS = ["H00986", "H00987", "H00988", "H00989", "H00990", "H00991", "H00992", "H00993", "H00994", "H00995"]


def sha(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()


# ------------------------------------------------------------------ 数据
def load_prices() -> pd.DataFrame:
    j = json.loads(L018.read_text(encoding="utf-8"))
    cols = {}
    for code in ["H00300", "H00905"] + SECTORS:
        rows = [r for r in j["targets"][code]["rows"] if not r[0].endswith("-01-01")]
        s = pd.Series([float(r[1]) for r in rows], index=pd.to_datetime([r[0] for r in rows]))
        cols[code] = s[~s.index.duplicated(keep="last")]
    df = pd.DataFrame(cols).sort_index()
    lv = json.loads(EXTRA.read_text(encoding="utf-8"))["lowvol"]["rows"]
    s = pd.Series([float(r[1]) for r in lv], index=pd.to_datetime([r[0] for r in lv]))
    s = s[~s.index.duplicated(keep="last")]
    s = s[s.index.strftime("%m-%d") != "01-01"]
    df = df.join(s.rename("H20269"), how="left")
    df = df[df.index >= "2005-01-01"]
    return df


PX = load_prices()
CAL = PX.index
RET = PX.pct_change()
RF_D = RF_Y / 252
FEE_D = FEE_Y / 252


def month_ends(cal: pd.DatetimeIndex) -> list[pd.Timestamp]:
    s = pd.Series(cal, index=cal)
    return list(s.groupby(cal.to_period("M")).max())


MENDS = month_ends(CAL)
POS = {d: i for i, d in enumerate(CAL)}


def load_signal() -> pd.DataFrame:
    df = pd.read_csv(SIGNAL, dtype={"ym": str})
    df["decision_day"] = pd.to_datetime(df["decision_day"])
    return df.set_index("decision_day")


SIG = load_signal()


# ------------------------------------------------------------------ 引擎
def daily_weights(targets: dict[pd.Timestamp, dict[str, float]], days: pd.DatetimeIndex):
    """targets：决策日 → {资产: 权重}。决策日次一交易日收盘执行，再下一交易日起生效。
    返回 (逐日权重 DataFrame, 逐日成本 Series, 逐日所属决策日 Series)。"""
    assets = sorted({a for t in targets.values() for a in t})
    W = pd.DataFrame(np.nan, index=days, columns=assets)
    owner = pd.Series(pd.NaT, index=days)
    cost = pd.Series(0.0, index=days)
    dec_sorted = sorted(targets)
    prev = None
    for d in dec_sorted:
        i = POS[d]
        if i + 2 >= len(CAL):
            continue
        exe, eff = CAL[i + 1], CAL[i + 2]
        vec = pd.Series(targets[d]).reindex(assets).fillna(0.0)
        if prev is not None and exe in cost.index:
            risky = [a for a in assets if a != "CASH"]  # 现金腿不计成本
            cost.loc[exe] += COST * float((vec[risky] - prev[risky]).abs().sum())
        mask = days >= eff
        W.loc[mask] = vec.values
        owner.loc[mask] = d
        prev = vec
    return W, cost, owner


def port_returns(W: pd.DataFrame, cost: pd.Series, days: pd.DatetimeIndex, asset_map: dict[str, str] | None = None):
    asset_map = asset_map or {}
    r = pd.Series(0.0, index=days)
    wsum = pd.Series(0.0, index=days)
    for a in W.columns:
        w = W[a].reindex(days)
        if a == "CASH":
            r += w * RF_D
        else:
            src = asset_map.get(a, a)
            r += w * RET[src].reindex(days)
            wsum += w
    r += (1 - wsum - (W["CASH"].reindex(days) if "CASH" in W.columns else 0.0)) * RF_D
    r -= wsum * FEE_D
    r -= cost.reindex(days).fillna(0.0)
    return r, wsum


def metrics(r: pd.Series) -> dict:
    r = r.dropna()
    n = len(r)
    years = (r.index[-1] - r.index[0]).days / 365.25
    af = n / years
    nav = (1 + r).cumprod()
    peak = nav.cummax()
    dd = nav / peak - 1
    t = dd.idxmin()
    p = nav.loc[:t].idxmax()
    ex = r - RF_D
    return {
        "ann": float(nav.iloc[-1] ** (1 / years) - 1),
        "vol": float(r.std(ddof=1) * np.sqrt(af)),
        "sharpe": float(ex.mean() / ex.std(ddof=1) * np.sqrt(af)),
        "mdd": float(dd.min()),
        "mddPeak": p.strftime("%Y-%m-%d"),
        "mddTrough": t.strftime("%Y-%m-%d"),
        "days": n,
        "start": r.index[0].strftime("%Y-%m-%d"),
        "end": r.index[-1].strftime("%Y-%m-%d"),
    }


def crash_segments(code: str, days: pd.DatetimeIndex, thr: float = 0.20):
    px = PX[code].reindex(days)
    segs = []
    peak_d, peak_v = days[0], px.iloc[0]
    trough_d, trough_v, in_dd = None, None, False
    for d, v in px.items():
        if v >= peak_v:
            if in_dd:
                segs.append((peak_d, trough_d))
                in_dd = False
            peak_d, peak_v = d, v
            trough_d, trough_v = d, v
            continue
        if trough_v is None or v < trough_v:
            trough_d, trough_v = d, v
        if v / peak_v - 1 <= -thr:
            in_dd = True
    if in_dd:
        segs.append((peak_d, trough_d))
    return segs


def seg_ret(r: pd.Series, a, b) -> float:
    x = r[(r.index > a) & (r.index <= b)]
    return float((1 + x).prod() - 1)


def evaluate_single(targets_w: dict, code: str, start: pd.Timestamp, end: str, cost_mult: float = 1.0,
                    detail: bool = True) -> dict:
    """单一股票资产 + 现金：targets_w 决策日 → 股票权重。返回 S / X / Hold 指标与 ΔS。"""
    global COST
    old = COST
    COST = old * cost_mult
    tg = {d: {"EQ": w, "CASH": 1 - w} for d, w in targets_w.items()}
    days = CAL[(CAL >= start) & (CAL <= end)]
    W, cost, owner = daily_weights(tg, days)
    COST = old
    W = W.loc[days]
    cost = cost.loc[days]
    cost.iloc[0] = 0.0  # 窗口起点视为已持有
    rS, wS = port_returns(W, cost, days, {"EQ": code})
    wbar = float(wS.mean())
    rX = wbar * RET[code].reindex(days) + (1 - wbar) * RF_D - wbar * FEE_D
    rH = RET[code].reindex(days) - FEE_D
    mS, mX = metrics(rS), metrics(rX)
    out = {"wbar": wbar, "S": mS, "X": mX, "dSharpe": mS["sharpe"] - mX["sharpe"], "dMddPp": (mS["mdd"] - mX["mdd"]) * 100}
    if not detail:
        return out
    out["Hold"] = metrics(rH)
    segs = crash_segments(code, days)
    srows, lsS, lsX = [], 0.0, 0.0
    for a, b in segs:
        s_, x_, h_ = seg_ret(rS, a, b), seg_ret(rX, a, b), seg_ret(rH, a, b)
        srows.append({"peak": a.strftime("%Y-%m-%d"), "trough": b.strftime("%Y-%m-%d"), "S": s_, "X": x_, "index": h_})
        lsS += -s_
        lsX += -x_
    out["crashes"] = srows
    out["L"] = lsS / lsX if lsX > 0 else None
    # 两半
    halves = {}
    for nm, (a, b) in {"H1": (days[0], pd.Timestamp(H1_END)), "H2": (pd.Timestamp(H1_END) + pd.Timedelta(days=1), days[-1])}.items():
        m = (days >= a) & (days <= b)
        halves[nm] = metrics(rS[m])["sharpe"] - metrics(rX[m])["sharpe"]
    out["halves"] = halves
    # 按年
    yrs = {}
    for y in sorted(set(days.year)):
        m = days.year == y
        if m.sum() < 60:
            continue
        yrs[str(y)] = {"S": float((1 + rS[m]).prod() - 1), "X": float((1 + rX[m]).prod() - 1)}
    out["years"] = yrs
    loo = []
    for y in sorted(set(days.year)):
        m = days.year != y
        loo.append(metrics(rS[m])["sharpe"] - metrics(rX[m])["sharpe"])
    out["leaveOneYearOutMin"] = float(min(loo))
    out["leaveOneYearOutMax"] = float(max(loo))
    wm = pd.Series([targets_w[d] for d in sorted(targets_w) if start <= CAL[min(POS[d] + 2, len(CAL) - 1)] <= pd.Timestamp(end)])
    out["tierMonths"] = {f"{k:.2f}": int(v) for k, v in wm.value_counts().sort_index().items()}
    out["switches"] = int((wm.diff().fillna(0) != 0).sum())
    out["costAnn"] = float(cost.sum() / ((days[-1] - days[0]).days / 365.25))
    # 描述：各仓位档所在持有期的指数平均收益（每个持有期一个样本；只报告）
    ow = owner.loc[days]
    per = pd.DataFrame({"own": ow, "r": RET[code].reindex(days)}).groupby("own")["r"].apply(lambda x: float((1 + x).prod() - 1))
    tiers = {}
    for d, v in per.items():
        tiers.setdefault(f"{targets_w[d]:.2f}", []).append(v)
    out["tierIndexReturn"] = {k: {"periods": len(v), "mean": float(np.mean(v)), "hit": float(np.mean(np.array(v) > 0))} for k, v in sorted(tiers.items())}
    return out


def window_decisions(targets: dict, start: pd.Timestamp, end: str) -> list[pd.Timestamp]:
    """主窗口内生效的决策日（含窗口起点时正在生效的那一个）。"""
    ds = sorted(targets)
    eff = {d: CAL[POS[d] + 2] for d in ds if POS[d] + 2 < len(CAL)}
    inside = [d for d in ds if d in eff and start <= eff[d] <= pd.Timestamp(end)]
    before = [d for d in ds if d in eff and eff[d] < start]
    return ([before[-1]] if before else []) + inside


def placebo(targets: dict, code: str, start, end, actual: float) -> dict:
    ds = window_decisions(targets, start, end)
    vals = [targets[d] for d in ds]
    n = len(vals)
    res = []
    for k in range(12, n - 12 + 1):
        sh = vals[-k:] + vals[:-k]
        tg = dict(zip(ds, sh))
        res.append(evaluate_single(tg, code, start, end, detail=False)["dSharpe"])
    res = np.array(res)
    return {"n": int(len(res)), "p": float((res >= actual - 1e-12).mean()), "median": float(np.median(res)),
            "q90": float(np.quantile(res, 0.9))}


# ------------------------------------------------------------------ 信号
def zscore(series: pd.Series, win: int = 60, minp: int = 24) -> pd.Series:
    out = pd.Series(np.nan, index=series.index)
    vals = series.values
    for i in range(len(vals)):
        if np.isnan(vals[i]):
            continue
        lo = max(0, i - win + 1)
        x = vals[lo:i + 1]
        x = x[~np.isnan(x)]
        if len(x) < minp:
            continue
        sd = x.std(ddof=1)
        out.iloc[i] = (vals[i] - x.mean()) / sd if sd > 0 else 0.0
    return out


def c1_targets(agg: int = 3, win: int = 60, thr: float = 1.0, minp: int = 24, col: str = "npr", start_ym: str = "2007-06"):
    s = SIG[f"{col}{agg}"].astype(float).copy()
    s[SIG["ym"] < start_ym] = np.nan
    z = zscore(s, win, minp)
    tg = {}
    for d, v in z.items():
        if np.isnan(v):
            continue
        tg[d] = 1.0 if v >= thr else (0.5 if v <= -thr else 0.75)
    return tg, z


def c1_buyonly(agg=3):
    s = SIG[f"buy{agg}"].astype(float).copy()
    s[SIG["ym"] < "2007-06"] = np.nan
    z = zscore(s, 60, 24)
    return {d: (1.0 if v >= 1 else (0.5 if v <= -1 else 0.75)) for d, v in z.items() if not np.isnan(v)}


def wave_targets(col: str = "e1_events", mult: float = 2.0, nmin: int = 10, hold: int = 6, start_ym: str = "2007-06"):
    s = SIG[col].astype(float).copy()
    s = s[SIG["ym"] >= start_ym]
    idx = list(s.index)
    waves, tg = [], {}
    last_wave = -10**9
    for i, d in enumerate(idx):
        if i < 12:
            continue
        base = s.iloc[i - 12:i].mean()
        if s.iloc[i] >= mult * base and s.iloc[i] >= nmin:
            waves.append(d.strftime("%Y-%m"))
            last_wave = i
        tg[d] = 1.0 if i - last_wave < hold else 0.75
    return tg, waves


# ------------------------------------------------------------------ 多资产探索
def evaluate_multi(targets: dict, start, end, label: str) -> dict:
    days = CAL[(CAL >= pd.Timestamp(start)) & (CAL <= pd.Timestamp(end))]
    W, cost, _ = daily_weights(targets, days)
    W = W.loc[days].fillna(0.0)
    cost = cost.loc[days]
    cost.iloc[0] = 0.0
    r, _ = port_returns(W, cost, days)
    m = metrics(r)
    m["label"] = label
    return m, r


def ma_signal(code: str, n: int = 10) -> dict:
    px = PX[code]
    me = pd.Series([px.loc[d] for d in MENDS], index=MENDS)
    ma = me.rolling(n).mean()
    return {d: bool(me.loc[d] >= ma.loc[d]) for d in MENDS if not np.isnan(ma.loc[d])}


def rel_mom(a: str, b: str, n: int = 12) -> dict:
    out = {}
    for i, d in enumerate(MENDS):
        if i < n:
            continue
        d0 = MENDS[i - n]
        if np.isnan(PX[a].loc[d0]) or np.isnan(PX[b].loc[d0]):
            continue
        out[d] = (PX[a].loc[d] / PX[a].loc[d0]) / (PX[b].loc[d] / PX[b].loc[d0]) - 1
    return out


def erp_monthly() -> dict:
    j = json.loads(ERP.read_text(encoding="utf-8"))
    s = pd.Series([float(r[1]) for r in j["rows"]], index=pd.to_datetime([r[0] for r in j["rows"]]))
    out = {}
    for d in MENDS:
        x = s[s.index <= d]
        if len(x):
            out[d] = float(x.iloc[-1])
    return out


def explore_windows():
    return {"W1": ("2014-01-02", CUT), "backfill": ("2006-01-04", "2013-12-31"), "recent": ("2023-11-01", "2026-11-25"),
            "full": ("2006-01-04", "2026-11-25")}


def run_explorations(c1z: pd.Series) -> dict:
    E = {}
    wins = explore_windows()
    hold300 = {d: {"H00300": 1.0} for d in MENDS}
    hold_lv = {d: {"H20269": 1.0} for d in MENDS if not np.isnan(PX["H20269"].loc[d])}
    mix = {d: {"H00300": 0.5, "H20269": 0.5} for d in hold_lv}
    trend = ma_signal("H00300", 10)
    rm = rel_mom("H20269", "H00300", 12)
    erp = erp_monthly()
    erp_s = pd.Series(erp)
    erp_med = erp_s.rolling(60, min_periods=60).median()

    def mk(fn):
        return {d: fn(d) for d in MENDS if fn(d) is not None}

    e1 = mk(lambda d: ({"H20269": 1.0} if rm[d] > 0 else {"H00300": 1.0}) if d in rm else None)
    e2 = mk(lambda d: ({"H00300": 1.0} if trend[d] else {"H20269": 1.0}) if d in trend and not np.isnan(PX["H20269"].loc[d]) else None)
    e3 = mk(lambda d: ({"H00300": 1.0} if erp[d] >= erp_med.loc[d] else {"H20269": 1.0})
            if d in erp and not np.isnan(erp_med.get(d, np.nan)) and not np.isnan(PX["H20269"].loc[d]) else None)
    zz = c1z.dropna()
    e4 = {d: ({"H00905": 1.0} if v >= 1 else ({"H20269": 1.0} if v <= -1 else {"H00300": 1.0})) for d, v in zz.items()}
    eq3 = {d: {"H00300": 1 / 3, "H00905": 1 / 3, "H20269": 1 / 3} for d in zz.index}
    # 行业动量
    e6, e6n, ew10 = {}, {}, {}
    for i, d in enumerate(MENDS):
        if i < 6:
            continue
        d0 = MENDS[i - 6]
        mom = {c: PX[c].loc[d] / PX[c].loc[d0] - 1 for c in SECTORS}
        top = sorted(mom, key=lambda c: (-mom[c], c))[:2]
        e6n[d] = {top[0]: 0.5, top[1]: 0.5}
        ew10[d] = {c: 0.1 for c in SECTORS}
        if d in trend and not np.isnan(PX["H20269"].loc[d]):
            e6[d] = e6n[d] if trend[d] else {"H20269": 1.0}
    lv_specs = {
        "E1_styleMom": e1, "E2_trend": e2, "E3_erp": e3,
        "hold300": hold300, "holdLowvol": hold_lv, "mix5050": mix,
    }
    out_lv = {}
    for nm, tg in lv_specs.items():
        out_lv[nm] = {}
        for wn, (a, b) in wins.items():
            if nm != "hold300" and wn in ("backfill", "full") and a < "2006-02-01":
                a = "2006-02-06"
            m, _ = evaluate_multi(tg, a, b, nm)
            out_lv[nm][wn] = m
    E["lowvol"] = out_lv
    # E4 分工合成（主窗口 W 与之后只报告）
    c1start = CAL[POS[min(zz.index)] + 2]
    out4 = {}
    for nm, tg in {"E4_divide": e4, "hold300": hold300, "eq3": eq3}.items():
        m, _ = evaluate_multi(tg, c1start, CUT, nm)
        out4[nm] = m
    E["E4"] = out4
    # E6 行业
    out6 = {}
    for nm, tg in {"E6_topTrend": e6, "E6_topNoTrend": e6n, "ew10": ew10, "hold300": hold300}.items():
        out6[nm] = {}
        for wn, (a, b) in {"W1": wins["W1"], "full": ("2006-07-03", "2026-11-25"), "validate2015": ("2015-01-05", CUT)}.items():
            m, _ = evaluate_multi(tg, a, b, nm)
            out6[nm][wn] = m
    E["E6"] = out6
    E["E5"] = e5_basket(trend)
    return E


def e5_basket(trend: dict) -> dict:
    ct = [r for r in csv.DictReader(CT.open(encoding="utf-8")) if r["candidate"] == "E1" and r["sample"] == "all"]
    me_by_ym = {d.strftime("%Y%m"): d for d in MENDS}
    rows = []
    for r in ct:
        ym = r["ym"]
        d = me_by_ym.get(ym)
        if d is None:
            continue
        i = MENDS.index(d)
        d_prev = MENDS[i - 1]
        m300 = PX["H00300"].loc[d] / PX["H00300"].loc[d_prev] - 1
        mlv = PX["H20269"].loc[d] / PX["H20269"].loc[d_prev] - 1
        n = int(r["n"])
        w = min(n, 20) / 20
        basket = w * float(r["ev"]) + (1 - w) * m300
        on = trend.get(d_prev, True)
        rows.append({"ym": ym, "basket": basket, "m300": m300, "mlv": mlv, "on": on})
    df = pd.DataFrame(rows)
    rf_m = RF_Y / 12

    def mm(x):
        x = pd.Series(x)
        nav = (1 + x).cumprod()
        yrs = len(x) / 12
        ex = x - rf_m
        return {"ann": float(nav.iloc[-1] ** (1 / yrs) - 1), "vol": float(x.std(ddof=1) * np.sqrt(12)),
                "sharpe": float(ex.mean() / ex.std(ddof=1) * np.sqrt(12)), "mdd": float((nav / nav.cummax() - 1).min())}

    sw = (df["on"] != df["on"].shift()).fillna(False)
    tc = sw.astype(float) * 2 * COST
    out = {
        "months": int(len(df)), "start": df["ym"].iloc[0], "end": df["ym"].iloc[-1],
        "basketAlways": mm(df["basket"]),
        "E5a_trendElseLowvol": mm(np.where(df["on"], df["basket"], df["mlv"]) - tc),
        "E5b_trendElseCash": mm(np.where(df["on"], df["basket"], rf_m) - tc),
        "hold300": mm(df["m300"]),
        "trend300ElseCash": mm(np.where(df["on"], df["m300"], rf_m) - tc),
        "note": "月度近似：事件篮子用 L-054 ct-monthly 的 E1 / all / ev（事件股等权、毛收益），w = min(n,20)/20，其余 H00300；趋势用上月末 H00300 对 10 个月均线；切换按两侧各 0.1% 扣。",
    }
    return out


def grid_c1() -> list[dict]:
    rows = []
    for agg in (1, 3, 6):
        for win in (36, 60, 120):
            for thr in (0.5, 1.0):
                tg, _ = c1_targets(agg, win, thr)
                rows.append({"agg": agg, "win": win, "thr": thr, **pick(evaluate_single(tg, "H00300", W_START, CUT, detail=False))})
    return rows


def grid_c2() -> list[dict]:
    rows = []
    for mult in (1.5, 2.0, 3.0):
        for nmin in (5, 10, 20):
            for hold in (3, 6, 12):
                tg, waves = wave_targets("e1_events", mult, nmin, hold)
                rows.append({"mult": mult, "nmin": nmin, "hold": hold, "waves": len(waves),
                             **pick(evaluate_single(tg, "H00300", W_START, CUT, detail=False))})
    return rows


def pick(r: dict) -> dict:
    return {"dSharpe": r["dSharpe"], "dMddPp": r["dMddPp"], "wbar": r["wbar"], "sharpeS": r["S"]["sharpe"], "mddS": r["S"]["mdd"],
            "annS": r["S"]["ann"], "annX": r["X"]["ann"]}


def holm(ps: dict) -> dict:
    items = sorted(ps.items(), key=lambda kv: kv[1])
    m = len(items)
    out, run = {}, 0.0
    for i, (k, p) in enumerate(items):
        run = max(run, min(1.0, (m - i) * p))
        out[k] = run
    return out


# ------------------------------------------------------------------ 主流程
C1T, C1Z = c1_targets()
C2T, C2W = wave_targets()
W_START = CAL[POS[min(C1T)] + 2]


def full_eval(tg: dict, name: str) -> dict:
    r = evaluate_single(tg, "H00300", W_START, CUT)
    r["cost2x"] = evaluate_single(tg, "H00300", W_START, CUT, cost_mult=2.0, detail=False)["dSharpe"]
    wbar = r["wbar"]
    r["ex2015"] = evaluate_single(neutralize(tg, wbar), "H00300", W_START, CUT, detail=False)["dSharpe"]
    r["csi500"] = evaluate_single(tg, "H00905", W_START, CUT)
    r["placebo"] = placebo(tg, "H00300", W_START, CUT, r["dSharpe"])
    return r


def neutralize(tg: dict, wbar: float) -> dict:
    """持有期与 2015-07-01 至 2016-06-30 有交集的决策 → w̄。"""
    ds = sorted(tg)
    out = dict(tg)
    for i, d in enumerate(ds):
        if POS[d] + 2 >= len(CAL):
            continue
        eff = CAL[POS[d] + 2]
        nxt = CAL[POS[ds[i + 1]] + 1] if i + 1 < len(ds) and POS[ds[i + 1]] + 1 < len(CAL) else CAL[-1]
        if eff <= pd.Timestamp(NEUTRAL_END) and nxt >= pd.Timestamp(NEUTRAL_START):
            out[d] = wbar
    return out


def gates(r: dict, holm_p: float) -> dict:
    g = {
        "G1": r["dSharpe"] >= 0.05,
        "G2": (r["dMddPp"] >= -1.0) and (r["L"] is not None and r["L"] <= 1.0),
        "G3": r["halves"]["H1"] > 0 and r["halves"]["H2"] > 0,
        "G4": holm_p <= 0.10,
        "G5": r["cost2x"] > 0,
        "G6": r["ex2015"] > 0,
        "G7": r["csi500"]["dSharpe"] > 0,
    }
    if all(g.values()):
        lvl = "历史未证伪"
    elif g["G1"] and g["G2"] and g["G3"]:
        lvl = "部分成立"
    else:
        lvl = "不通过"
    return {"gates": g, "level": lvl}


def main() -> None:
    res = {"meta": {
        "study": "L-076", "spec": "docs/research/divergent-cn-select-2026-11-30/SPEC.md",
        "inputs": {p.name: sha(p) for p in [L018, EXTRA, ERP, CT, SIGNAL]},
        "window": {"start": W_START.strftime("%Y-%m-%d"), "end": CUT, "h1End": H1_END},
        "conventions": "日收益；决策日次一交易日收盘调仓、再下一日生效；调仓 |Δw|×0.1%；股票管理费 0.2%/年；现金 1.5%/年；X 为同平均仓位逐日再平衡、不扣调仓成本；夏普用日超额收益、按窗口实际年交易日数年化。",
    }}
    c1 = full_eval(C1T, "C1")
    c2 = full_eval(C2T, "C2")
    hp = holm({"C1": c1["placebo"]["p"], "C2": c2["placebo"]["p"]})
    c1["holmP"], c2["holmP"] = hp["C1"], hp["C2"]
    c1["verdict"] = gates(c1, hp["C1"])
    c2["verdict"] = gates(c2, hp["C2"])
    c1["signal"] = [{"d": d.strftime("%Y-%m-%d"), "npr": (None if np.isnan(SIG.loc[d, "npr3"]) else float(SIG.loc[d, "npr3"])),
                     "z": (None if np.isnan(C1Z.loc[d]) else float(C1Z.loc[d])), "w": C1T.get(d)} for d in SIG.index if SIG.loc[d, "ym"] >= "2007-06"]
    c2["waves"] = C2W
    c2["signal"] = [{"d": d.strftime("%Y-%m-%d"), "n": int(SIG.loc[d, "e1_events"]), "w": C2T.get(d)} for d in SIG.index if SIG.loc[d, "ym"] >= "2007-06"]
    res["C1"], res["C2"] = c1, c2
    # 报告窗口
    t12, _ = c1_targets(minp=12)
    rep_start12 = CAL[POS[min(t12)] + 2]
    res["report"] = {
        "C1_min12": pick(evaluate_single(t12, "H00300", rep_start12, CUT, detail=False)) | {"start": rep_start12.strftime("%Y-%m-%d")},
        "C2_from2008": None,
    }
    c2start = CAL[POS[min(C2T)] + 2]
    res["report"]["C2_from2008"] = pick(evaluate_single(C2T, "H00300", c2start, CUT, detail=False)) | {"start": c2start.strftime("%Y-%m-%d")}
    # 探索
    E = run_explorations(C1Z)
    E["E7_buyback"] = {}
    t7, w7 = wave_targets("e2_events", 2.0, 5, 6, start_ym="2011-01")
    s7 = max(W_START, CAL[POS[min(t7)] + 2])
    E["E7_buyback"] = pick(evaluate_single(t7, "H00300", s7, CUT, detail=False)) | {"waves": w7, "start": s7.strftime("%Y-%m-%d")}
    g8 = grid_c1()
    g9 = grid_c2()
    E["E8_gridC1"] = {"rows": g8, "share_pos": float(np.mean([r["dSharpe"] > 0 for r in g8])), "median": float(np.median([r["dSharpe"] for r in g8]))}
    E["E9_gridC2"] = {"rows": g9, "share_pos": float(np.mean([r["dSharpe"] > 0 for r in g9])), "median": float(np.median([r["dSharpe"] for r in g9]))}
    E["E10_buyOnly"] = pick(evaluate_single(c1_buyonly(), "H00300", W_START, CUT, detail=False))
    res["explore"] = E
    (HERE / "results.json").write_text(json.dumps(res, ensure_ascii=False, indent=1, default=str) + "\n", encoding="utf-8")
    for nm in ("C1", "C2"):
        r = res[nm]
        print(nm, r["verdict"], "dS=%.3f" % r["dSharpe"], "S", {k: round(v, 4) if isinstance(v, float) else v for k, v in r["S"].items()},
              "X", {k: round(v, 4) if isinstance(v, float) else v for k, v in r["X"].items()}, "L", r["L"], "halves", r["halves"],
              "p", r["placebo"], "holm", r["holmP"], "cost2x", r["cost2x"], "ex2015", r["ex2015"], "csi500", r["csi500"]["dSharpe"])


if __name__ == "__main__":
    main()
