#!/usr/bin/env python3
"""L-094 主实现：站内在用 / 在跟踪规则的近期体检（描述性，按冻结 SPEC.md，提交 04c43d6a）。

用法（仓库根目录）：
  node docs/research/recent-health-2026-11-30/cn_series.mjs <临时目录>/l094_cn.json
  research-py/.venv/bin/python -I docs/research/recent-health-2026-11-30/run.py <临时目录>/l094_cn.json
输出：同目录 results.json（只含汇总、滚动超额与回撤差；不写任何原始月度收益——AQR 条款）。
"""
from __future__ import annotations

import hashlib
import json
import math
import sys
from datetime import date, timedelta
from pathlib import Path
from statistics import median

import numpy as np

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
MAIN_REPO = Path("/Users/hassan/AndroidStudioProjects/WebWS/BusinessWeb")
R = ROOT / "docs/research"
CN_PATH = Path(sys.argv[1]) if len(sys.argv) > 1 else None
sys.path.insert(0, str(R / "strategy-optimize-2026-11-30"))
sys.path.insert(0, str(R / "strategy-optimize-r2-2026-11-30"))
import modules as M  # noqa: E402
import r2common as C  # noqa: E402

if not M.P["aqr"].exists():  # worktree 没有未入库的 AQR 原始文件：只读主仓库同一文件（SHA 校验不变）
    M.P["aqr"] = MAIN_REPO / "data-raw/managed-futures/raw/aqr-Time-Series-Momentum-Factors-Monthly.xlsx"


def stop(msg):
    raise SystemExit(f"停止：{msg}")


def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


for k in ("ff", "tiers", "sec", "industry", "aqr"):
    if sha(M.P[k]) != M.SHA[k]:
        stop(f"{M.P[k]} SHA 不符")

STARTS = {"2010": "2010", "2015": "2015", "2020": "2020", "2023": "2023"}
WKEYS = ["2010", "2015", "2020", "2023"]


# ================================================================ 通用统计
def mstats(rs, rf):
    """月度：年化、最大回撤（从 1 起算）、夏普（超额 ÷ 标准差 × √12）。"""
    rs, rf = np.asarray(rs, float), np.asarray(rf, float)
    nav = np.r_[1.0, np.cumprod(1 + rs)]
    ex = rs - rf
    return {"cagr": float(nav[-1] ** (12 / len(rs)) - 1), "mdd": float((nav / np.maximum.accumulate(nav) - 1).min()),
            "sharpe": float(ex.mean() / ex.std(ddof=1) * math.sqrt(12)), "n": int(len(rs))}


def dstats(rs, d0, d1, rf_daily=0.015 / 252, btc=False):
    """日度：rs 为 (d0, d1] 的日收益；d0 为基准日（净值 1）。A 股年化按 365.25 日历天；BTC 按 L-039（365 天、rf 0）。"""
    rs = np.asarray(rs, float)
    nav = np.r_[1.0, np.cumprod(1 + rs)]
    mdd = float((nav / np.maximum.accumulate(nav) - 1).min())
    if btc:
        n = len(rs)
        sig = math.sqrt(365 * float(np.var(rs, ddof=1)))
        return {"cagr": float(nav[-1] ** (365 / n) - 1), "mdd": mdd, "sharpe": 365 * float(np.mean(rs)) / sig, "n": n}
    days = (date.fromisoformat(d1) - date.fromisoformat(d0)).days
    ex = rs - rf_daily
    return {"cagr": float(nav[-1] ** (365.25 / days) - 1), "mdd": mdd,
            "sharpe": float(ex.mean() / ex.std(ddof=1) * math.sqrt(252)), "n": int(len(rs))}


def to_monthly(dates, rs):
    """日收益 → 月收益（按日期的年月分组复利）。"""
    out = {}
    for d, r in zip(dates, rs):
        m = d[:7]
        out[m] = out.get(m, 1.0) * (1 + r)
    return {m: v - 1 for m, v in out.items()}


def rolling(ms, s, b, k=36):
    """滚动 k 个月：年化差（几何）与回撤差（策略 − 对照，正 = 更浅）。返回 [[月, 超额, 回撤差], ...]。"""
    out = []
    for j in range(k - 1, len(ms)):
        win = ms[j - k + 1:j + 1]
        a = mstats([s[t] for t in win], [0.0] * k)
        c = mstats([b[t] for t in win], [0.0] * k)
        out.append([ms[j], a["cagr"] - c["cagr"], a["mdd"] - c["mdd"]])
    return out


def episodes(roll, X, Y, kind, tol2):
    """SPEC 第 3 节：最近一次「明显有效 / 明显失效」的窗口（只看 2010 年以后的月末点）。"""
    pts = [p for p in roll if p[0] >= "2010-01"]

    def good(p):
        return p[1] >= X or (kind == "守" and p[2] >= Y and p[1] >= -tol2)

    def bad(p):
        return p[1] <= -X and not (kind == "守" and p[2] >= Y)
    g = [p for p in pts if good(p)]
    b = [p for p in pts if bad(p)]

    def span(p):
        return None if p is None else {"end": p[0], "start": M.add_month(p[0], -35), "excess": p[1], "ddDiff": p[2]}
    return {"lastGood": span(g[-1] if g else None), "lastBad": span(b[-1] if b else None),
            "latest": span(pts[-1] if pts else None), "goodShare": len(g) / len(pts) if pts else None,
            "badShare": len(b) / len(pts) if pts else None, "points": len(pts)}


def yearend(roll):
    """滚动读数在每年 12 月（及最后一个月）的取值，供页面表格。"""
    pts = {p[0]: p for p in roll}
    keys = sorted(m for m in pts if m.endswith("-12") and m >= "2010-12")
    last = max(pts) if pts else None
    if last and last not in keys:
        keys.append(last)
    return [[m, pts[m][1], pts[m][2]] for m in keys]


def verdict(win, kind, adv, other_ok, short=False):
    """SPEC 第 4 节。win[w] = {"adv": bool, "other": bool}。"""
    if short:
        return "样本太短"
    a15, a20, o15 = win["2015"]["adv"], win["2020"]["adv"], win["2015"]["other"]
    if a15 and a20 and o15:
        return "仍有效"
    if not a15 and not a20:
        return "已失效"
    return "减弱"


def judge(s, b, kind, tol):
    """优势方向与另一边（容差已 × 2）。s / b 为同窗口指标。"""
    if kind == "守":
        return {"adv": s["mdd"] - b["mdd"] > 0, "other": s["cagr"] - b["cagr"] >= -tol / 100}
    if kind == "攻":
        return {"adv": s["cagr"] - b["cagr"] > 0, "other": s["mdd"] - b["mdd"] >= -tol / 100}
    if kind == "效率-回撤":
        return {"adv": s["sharpe"] - b["sharpe"] > 0, "other": s["mdd"] - b["mdd"] >= -tol / 100}
    if kind == "效率-年化":
        return {"adv": s["sharpe"] - b["sharpe"] > 0, "other": s["cagr"] - b["cagr"] >= -tol / 100}
    stop(kind)


def monthly_block(name, ms_all, S, B, rf, kind, tol, X, Y, extras=None, end_note=None, label_b="对照"):
    """月度规则：四个窗口 + 滚动 + 结论。S / B / extras 为 {月: 收益}，rf 为 {月: rf}。"""
    extras = extras or {}
    out = {"windows": {}, "freq": "M", "end": ms_all[-1]}
    for w in WKEYS:
        ms = [t for t in ms_all if t >= f"{w}-01"]
        if len(ms) < 12:
            out["windows"][w] = None
            continue
        row = {"from": ms[0], "to": ms[-1], "S": mstats([S[t] for t in ms], [rf[t] for t in ms]),
               "B": mstats([B[t] for t in ms], [rf[t] for t in ms])}
        for k, ser in extras.items():
            mk = [t for t in ms if t in ser]
            if len(mk) == len(ms):
                row[k] = mstats([ser[t] for t in ms], [rf[t] for t in ms])
        row["judge"] = judge(row["S"], row["B"], kind, tol)
        out["windows"][w] = row
    roll = rolling(ms_all, S, B)
    out["rolling"] = {"yearEnd": yearend(roll), "episodes": episodes(roll, X, Y, kind, tol / 100)}
    out["verdict"] = verdict({w: out["windows"][w]["judge"] for w in ("2015", "2020")}, kind, None, None)
    return out


RES = {"study": "L-094", "spec": "docs/research/recent-health-2026-11-30/SPEC.md（冻结 04c43d6a）", "checks": {}, "rules": {}}

# ================================================================ 美股
ff = json.loads(M.P["ff"].read_text())
MKT = {m: (x + rf) / 100 for m, x, rf in ff["rows"]}
RF = {m: rf / 100 for m, x, rf in ff["rows"]}
TIER = {r["d"]: r["pageFinal"] for r in json.loads(M.P["tiers"].read_text())["realtime"]}
SHARE = M.SHARE


def w_of(t, lag=1):
    return SHARE[TIER[M.add_month(t, -lag)]]


# --- L-037 S1：按 modules.build_s1 重算并与 L-037 入库序列逐位核对
sec = json.loads(M.P["sec"].read_text())["series"]
SEC = dict(zip(sec["months"], sec["S1"]))
EW = dict(zip(sec["months"], sec["EW"]))
kms, K = M.kf12_matrix(M.P["kf12"])
SEC2 = M.build_s1(kms, K, M.s1_selection(kms, K), M.months("1927-07", M.END))
RES["checks"]["s1_vs_L037_maxdiff"] = max(abs(SEC[t] - SEC2[t]) for t in SEC2)
if RES["checks"]["s1_vs_L037_maxdiff"] > 1e-9:
    stop("S1 与 L-037 不符")

# --- L-026 倾斜
TILT, TILT_M = M._tilt(M.P["industry"])
ref = json.loads(M.P["l061"].read_text())["module_stats"]["TILT"]
cov = M.months(*ref["coverage"])
RES["checks"]["tilt_vs_L061"] = abs(M.cagr([TILT[t] for t in cov]) - ref["cagr"]) + abs(M.mdd([TILT[t] for t in cov]) - ref["mdd"])
if RES["checks"]["tilt_vs_L061"] > 1e-9:
    stop("TILT 与 L-061 不符")

# --- 管理期货（AQR，扣 1.5%/年）
TS = M.read_tsmom(M.P["aqr"])
MF = M.build_mf(TS, RF)

# --- L-074 回补信号（直接用 r2common.Signals，不调用 modules.load()）
P2 = C.P2
for k in ("gsr", "l074"):
    if sha(P2[k]) != C.SHA2[k]:
        stop(f"{P2[k]} SHA 不符")
sg = C.Signals(json.loads(P2["gsr"].read_text()))
sig_ms = M.months(C.SIG0, C.SIG1)
T = {m: sg.trend(m) for m in sig_ms}
S_sig = [m for m in sig_ms if sg.panic(m) and sg.deep(m) and sg.fade(m) and T[m]]
ref74 = json.loads(P2["l074"].read_text())["signal"]["months"]
if [m for m in S_sig if "1973-03" <= m <= "2026-10"] != ref74:
    stop("回补信号与 L-074 不符")
RES["checks"]["l074_signal_months"] = len(ref74)
WIN6 = C.window_set(S_sig, 1, 6)


def refill(t, lag_t=1):
    return t in WIN6 and T.get(M.add_month(t, -lag_t), False)


def make(mf=False, ref=False, wfn=w_of):
    def f(t):
        e = wfn(t)
        if ref and refill(t):
            e = 1.0
        s = min(0.15, 1 - e) if mf else 0.0
        o = {"MKT": e, "CASH": 1 - e - s}
        if s:
            o["MF"] = s
        return o
    return f


def m13_series(ms, sleeves, mf=False, spread=0.015):
    """L-055 口径：w = min(1.3, 1.3 × 档位)，卫星 s = min(0.15, 1.3 − w)；现金为负付 RF + 1.5%/年；不计套间成本。"""
    out = {}
    for t in ms:
        w = min(1.3, 1.3 * w_of(t))
        s = min(0.15, 1.3 - w) if mf else 0.0
        c = 1 - w - s
        rc = sleeves["CASH"][t] if c >= 0 else sleeves["CASH"][t] + spread / 12
        out[t] = w * sleeves["MKT"][t] + s * (sleeves["MF"][t] if mf else 0.0) + c * rc
    return out


SL = {"MKT": MKT, "CASH": RF, "MF": MF}
ALL_KF = M.months("1973-02", M.END)          # 2026-09
ALL_MF = M.months("1987-01", M.MF_END)       # 2026-05
B = M.run_portfolio(ALL_KF, make(), SL, 0.0005)
B_mf = M.run_portfolio(ALL_MF, make(), SL, 0.0005)
E1 = M.run_portfolio(ALL_MF, make(mf=True), SL, 0.0005)
R2 = M.run_portfolio(ALL_MF, make(mf=True, ref=True), SL, 0.0005)
M13 = m13_series(ALL_KF, SL)
C1 = m13_series(ALL_MF, SL, mf=True)

# 复现核对（1987-01 至 2026-05）：L-078 / L-055 公布值
chk = {"B": (B_mf, 0.1026), "E1": (E1, 0.1148), "R2": (R2, 0.1240), "H": (MKT, 0.1141), "M13": (M13, 0.1224), "C1": (C1, 0.1337)}
RES["checks"]["us_1987_2026_05_cagr"] = {k: round(M.cagr([s[t] for t in ALL_MF]), 5) for k, (s, _) in chk.items()}
bad = {k: v for k, (s, v) in chk.items() if abs(round(M.cagr([s[t] for t in ALL_MF]), 4) - v) > 0.00011}
if bad:
    stop(f"美股复现不符 {bad}")

U = RES["rules"]
U["v22"] = monthly_block("v22", ALL_KF, B, MKT, RF, "守", 2.0, 0.02, 0.10)
U["m13"] = monthly_block("m13", ALL_KF, M13, MKT, RF, "攻", 6.0, 0.02, 0.10, extras={"V22": B})
U["l037"] = monthly_block("l037", M.months("1928-01", M.END), SEC, MKT, RF, "效率-回撤", 6.0, 0.02, 0.10, extras={"EW": EW})
U["l026"] = monthly_block("l026", M.months("1937-01", M.END), TILT, TILT_M, RF, "效率-年化", 2.0, 0.02, 0.10)
U["l055"] = monthly_block("l055", ALL_MF, C1, M13, RF, "攻", 2.0, 0.01, 0.03, extras={"H": MKT, "E1": E1, "Bmf": B_mf})
U["l055_e1"] = monthly_block("l055_e1", ALL_MF, E1, B_mf, RF, "攻", 2.0, 0.01, 0.03, extras={"H": MKT})
U["l078"] = monthly_block("l078", ALL_MF, R2, B_mf, RF, "攻", 2.0, 0.01, 0.03, extras={"H": MKT, "E1": E1})
U["l078"]["refillMonths2015"] = sorted(t for t in ALL_MF if t >= "2015-01" and refill(t))

# --- ETF 实盘近似（只报告）：L-086 口径
Y = json.loads((HERE / "inputs/yahoo_month_end.json").read_text())["monthEnd"]


def mret(px):
    ks = sorted(px)
    return {b: px[b] / px[a] - 1 for a, b in zip(ks, ks[1:])}


SPY, BIL, DBMF, KMLM = (mret(Y[k]) for k in ("SPY", "BIL", "DBMF", "KMLM"))
ETF_MS = M.months("2021-01", "2026-11")
SLE = {"MKT": SPY, "CASH": BIL, "MF": {t: 0.5 * DBMF[t] + 0.5 * KMLM[t] for t in ETF_MS}}
etf = {"B": M.run_portfolio(ETF_MS, make(), SLE, 0.0005), "E1": M.run_portfolio(ETF_MS, make(mf=True), SLE, 0.0005),
       "R2": M.run_portfolio(ETF_MS, make(mf=True, ref=True), SLE, 0.0005), "M13": m13_series(ETF_MS, SLE),
       "C1": m13_series(ETF_MS, SLE, mf=True), "H": SPY}
U["etf"] = {"from": ETF_MS[0], "to": ETF_MS[-1], "note": "2026-11 到 11-27；股票 SPY、现金 BIL、管理期货 DBMF / KMLM 各半（不另扣费）",
            "windows": {}}
for w in ("2021", "2023"):
    ms = [t for t in ETF_MS if t >= f"{w}-01"]
    U["etf"]["windows"][w] = {k: mstats([s[t] for t in ms], [BIL[t] for t in ms]) for k, s in etf.items()}
U["etf"]["refillMonths"] = [t for t in ETF_MS if refill(t)]

# --- L-042 风格轮动（只用冻结到 2023-10 的 legs_dxus.csv）
import csv  # noqa: E402

LEGP = R / "style-rotation-2026-11-28/inputs/legs_dxus.csv"
LEG = {}
with open(LEGP, newline="") as f:
    for rec in csv.DictReader(f):
        LEG[rec["month"]] = {k: (float(v) if v != "" else None) for k, v in rec.items() if k != "month"}
if max(LEG) != "2023-10":
    stop("legs_dxus 末月不是 2023-10")
LEGS, PAIRS = M.LEGS, M.PAIRS
LMS = list(LEG)


def sty(kind, hold):
    out, prev = {}, None
    for h in hold:
        j = LMS.index(h)
        win = [LEG[m] for m in LMS[j - 12:j]]
        w = np.zeros(10)
        if kind == "B0":
            w[:] = 0.1
        elif kind == "R1":
            sc = {c: np.prod([1 + x[c] for x in win]) - 1 for c in LEGS}
            for c in sorted(LEGS, key=lambda c: (-sc[c], LEGS.index(c)))[:3]:
                w[LEGS.index(c)] = 1 / 3
        else:
            for a, b in PAIRS:
                d = round(float(np.sum(np.array([x[a] for x in win]) - np.array([x[b] for x in win]))), 10)
                ia, ib = LEGS.index(a), LEGS.index(b)
                if d > 0:
                    w[ia] += 0.2
                elif d < 0:
                    w[ib] += 0.2
                else:
                    w[ia] += 0.1
                    w[ib] += 0.1
        Rv = np.array([LEG[h][c] for c in LEGS])
        t = 1.0 if prev is None else float(np.abs(w - prev).sum())
        g = float(w @ Rv)
        out[h] = (1 + g) * (1 - 0.001 * t) - 1
        grown = w * (1 + Rv)
        prev = grown / grown.sum()
    return out


STY_MS = M.months("1991-11", "2023-10")
STY = {k: sty(k, STY_MS) for k in ("B0", "R1", "R2")}
STY_RF = {m: LEG[m]["RF"] for m in STY_MS}
STY_MKT = {m: LEG[m]["MKT"] for m in STY_MS}
l042 = json.loads((R / "style-rotation-2026-11-28/results.json").read_text())["markets"]["dxus"]
RES["checks"]["l042_sharpe_maxdiff"] = max(abs(mstats([STY[k][t] for t in STY_MS], [STY_RF[t] for t in STY_MS])["sharpe"] - l042[k]["sharpe"]) for k in ("B0", "R1", "R2"))
if RES["checks"]["l042_sharpe_maxdiff"] > 1e-9:
    stop("风格轮动与 L-042 不符")
U["l042"] = monthly_block("l042", STY_MS, STY["R2"], STY["B0"], STY_RF, "效率-回撤", 6.0, 0.02, 0.10, extras={"R1": STY["R1"], "MKT": STY_MKT})
U["l042"]["windows"]["2023"] = None
lock = json.loads((R / "style-rotation-2026-11-28/confirm/results.json").read_text())
U["l042"]["lockbox"] = {"hold": lock["hold"], "dxus": {k: lock["markets"]["dxus"][k] for k in ("B0", "R1", "R2", "MKT")},
                        "us": {k: lock["markets"]["us"][k] for k in ("B0", "R2")}, "em": {k: lock["markets"]["em"][k] for k in ("B0", "R2")},
                        "note": "锁箱段 2023-11 至 2026-09 只引用 confirm/results.json 已公布数字，未重算"}

# ================================================================ A 股：L-004 / L-062（15 指数）
if CN_PATH is None:
    stop("需要 cn_series.mjs 的输出路径")
CN = json.loads(CN_PATH.read_text())
CAL = CN["dates"]
TARGETS = list(CN["series"])
l062 = json.loads((R / "etf-timing-lowvol-2026-11-29/results.json").read_text())


def wstats_l004(eq, a, b):  # strategies.mjs windowStats 口径，只用于与 L-062 核对
    i0 = next(i for i, d in enumerate(CAL) if d >= a)
    i1 = max(i for i, d in enumerate(CAL) if d <= b)
    yrs = (date.fromisoformat(CAL[i1]) - date.fromisoformat(CAL[i0])).days / 365.25
    seg = np.asarray(eq[i0:i1 + 1], float)
    return {"annual": ((seg[-1] / seg[0]) ** (1 / yrs) - 1) * 100, "dd": float((seg / np.maximum.accumulate(seg) - 1).min()) * 100}


dif = 0.0
for code in TARGETS:
    mine = wstats_l004(CN["series"][code]["RLV"], *l062["windows"]["ALL"])
    th = l062["perIndex"][code]["ALL"]["RLV"]
    dif = max(dif, abs(mine["annual"] - th["annual"]), abs(mine["dd"] - th["dd"]))
RES["checks"]["l062_rlv_maxdiff"] = dif
if dif > 1e-9:
    stop(f"R-LV 与 L-062 不符 {dif}")
RES["checks"]["l056_maxdiff"] = CN["l056MaxDiff"]


def dret(eq):
    eq = np.asarray([np.nan if v is None else v for v in eq], float)
    return np.r_[np.nan, eq[1:] / eq[:-1] - 1]


CNR = {code: {k: dret(CN["series"][code][k]) for k in ("hold", "R0", "RLV")} for code in TARGETS}
LVR = dret(CN["lowvol"])
CN_END = CAL[-1]


def cn_window(a):
    i0 = next(i for i, d in enumerate(CAL) if d >= a)  # 窗口首日；基准日为前一交易日
    return i0, CAL[i0 - 1]


def cn_block(sname, kind, tol, X, Y, other_name=None):
    out = {"windows": {}, "freq": "D", "end": CN_END}
    for w in WKEYS:
        i0, d0 = cn_window(f"{w}-01-01")
        per = {}
        for code in TARGETS:
            r = CNR[code]
            per[code] = {k: dstats(r[k][i0:], d0, CN_END) for k in ("hold", "R0", "RLV")}
        S = [per[c][sname] for c in TARGETS]
        Bh = [per[c]["hold"] for c in TARGETS]
        dc = [s["cagr"] - b["cagr"] for s, b in zip(S, Bh)]
        dd = [s["mdd"] - b["mdd"] for s, b in zip(S, Bh)]
        row = {"from": CAL[i0], "to": CN_END,
               "S": {k: median([s[k] for s in S]) for k in ("cagr", "mdd", "sharpe")},
               "B": {k: median([b[k] for b in Bh]) for k in ("cagr", "mdd", "sharpe")},
               "dCagrMedian": median(dc), "dMddMedian": median(dd),
               "beatCagr": sum(x > 0 for x in dc), "beatMdd": sum(x > 0 for x in dd), "nIdx": len(TARGETS),
               "perIndex": {c: {"dCagr": a, "dMdd": b} for c, a, b in zip(TARGETS, dc, dd)}}
        if other_name:
            O = [per[c][other_name] for c in TARGETS]
            row[other_name] = {k: median([o[k] for o in O]) for k in ("cagr", "mdd", "sharpe")}
        if sname == "RLV":
            row["lowvol"] = dstats(LVR[i0:], d0, CN_END)
        if kind == "守":
            row["judge"] = {"adv": row["dMddMedian"] > 0, "other": row["dCagrMedian"] >= -tol / 100}
        else:
            row["judge"] = {"adv": row["dCagrMedian"] > 0, "other": row["dMddMedian"] >= -tol / 100}
        out["windows"][w] = row
    # 滚动：每个指数月末净值 → 36 个月年化差与回撤差，取 15 个中位数
    rolls = []
    for code in TARGETS:
        valid = [i for i in range(1, len(CAL))]
        ms_s = to_monthly([CAL[i] for i in valid], [CNR[code][sname][i] for i in valid])
        ms_b = to_monthly([CAL[i] for i in valid], [CNR[code]["hold"][i] for i in valid])
        ms = sorted(ms_s)[1:]  # 去掉只含 2004-12-31 的首月
        rolls.append({p[0]: p for p in rolling(ms, ms_s, ms_b)})
    keys = sorted(set.intersection(*[set(r) for r in rolls]))
    roll = [[m, median([r[m][1] for r in rolls]), median([r[m][2] for r in rolls])] for m in keys]
    out["rolling"] = {"yearEnd": yearend(roll), "episodes": episodes(roll, X, Y, kind, tol / 100), "aggregation": "15 个指数中位数"}
    out["verdict"] = verdict({w: out["windows"][w]["judge"] for w in ("2015", "2020")}, kind, None, None)
    return out


U["l004"] = cn_block("R0", "守", 2.0, 0.02, 0.10)
U["l062"] = cn_block("RLV", "攻", 6.0, 0.02, 0.10, other_name="R0")

# ================================================================ A 股：L-057 ERP 三档
FW = json.loads((ROOT / "scripts/research/erp-forward/frozen-window.json").read_text())
pe = {m: v for m, _, v in FW["lg"]}
y10 = {m: v for m, _, v in FW["y10"]}
erp_ms = sorted(m for m in pe if m in y10)
erp = np.array([100 / pe[m] - y10[m] for m in erp_ms])
z = {}
for j in range(59, len(erp_ms)):
    w60 = erp[j - 59:j + 1]
    z[erp_ms[j]] = (erp[j] - w60.mean()) / w60.std(ddof=1)
tier = {m: (1.0 if v >= 1 else 0.5 if v <= -1 else 0.75) for m, v in z.items()}
cal57 = [d for d in CAL if d != "2018-06-18"]
h300 = dict(zip(CAL, CN["series"]["H00300"]["hold"]))
px = np.array([h300[d] for d in cal57], float)
r57 = np.r_[np.nan, px[1:] / px[:-1] - 1]
DEC = {}
for i, d in enumerate(cal57):
    DEC[d[:7]] = i
first_m = min(tier)
dec_ms = [m for m in M.months(first_m, "2026-10")]
w57 = np.full(len(cal57), np.nan)
tr57 = np.zeros(len(cal57))
prev = None
for m in dec_ms:
    i = DEC[m]
    if i + 2 >= len(cal57):
        break
    w57[i + 2:] = tier[m]
    if prev is not None:
        tr57[i + 1] = abs(tier[m] - prev)
    prev = tier[m]
RF57, FEE57, COST57 = 0.015 / 252, 0.002 / 252, 0.001


def l057_eval(a, b=CN_END):
    idx = [i for i, d in enumerate(cal57) if a <= d <= b]
    ww, tt, rr = w57[idx], tr57[idx], r57[idx]
    if np.isnan(ww).any():
        stop(f"L-057 窗口 {a} 有空仓位")
    Cr = ww * rr + (1 - ww) * RF57 - ww * FEE57 - COST57 * tt
    wbar = float(ww.mean())
    Bc = wbar * rr + (1 - wbar) * RF57 - wbar * FEE57
    B0 = rr - FEE57
    return idx, Cr, Bc, B0, wbar


# 复现 L-057 主窗口（L-057 年化按 252 交易日；σ / MDD / 夏普与年化口径无关）
idx, Cr, Bc, B0, wbar = l057_eval("2010-04-02", "2023-10-31")
pub = json.loads((R / "erp-timing-cn-2026-11-28/results.json").read_text())["C1"]["main"]


def l057_pub_stats(Rr):
    nav = np.r_[1.0, np.cumprod(1 + Rr)]
    ex = Rr - RF57
    return {"sigma": float(Rr.std(ddof=1) * math.sqrt(252)), "mdd": float((nav / np.maximum.accumulate(nav) - 1).min()),
            "sharpe": float(ex.mean() / ex.std(ddof=1) * math.sqrt(252))}


mineC, mineB = l057_pub_stats(Cr), l057_pub_stats(Bc)
d57 = max(abs(mineC[k] - pub["C"][k]) for k in mineC) + max(abs(mineB[k] - pub["Bc"][k]) for k in mineB) + abs(wbar - pub["wbar"])
RES["checks"]["l057_main_maxdiff"] = d57
RES["checks"]["l057_tiers_2010_03_2023_09"] = {str(v): sum(1 for m in M.months("2010-03", "2023-09") if tier[m] == v) for v in (0.5, 0.75, 1.0)}
if d57 > 5e-4:
    stop(f"L-057 复现不符 {d57}")

U["l057"] = {"windows": {}, "freq": "D", "end": CN_END}
for w, a in (("2010", "2010-04-02"), ("2015", "2015-01-01"), ("2020", "2020-01-01"), ("2023", "2023-01-01")):
    idx, Cr, Bc, B0, wbar = l057_eval(a)
    d0 = cal57[idx[0] - 1]
    row = {"from": cal57[idx[0]], "to": CN_END, "wbar": wbar, "S": dstats(Cr, d0, CN_END), "B": dstats(Bc, d0, CN_END),
           "B0": dstats(B0, d0, CN_END)}
    row["judge"] = judge(row["S"], row["B"], "守", 2.0)
    U["l057"]["windows"][w] = row
# 滚动：每个 36 个月窗口用该窗口的平均仓位构造 Bc
valid = [i for i in range(len(cal57)) if not np.isnan(w57[i])]
mC, mB = {}, {}
months57 = sorted({cal57[i][:7] for i in valid})[1:]  # 首月不完整，去掉
roll57 = []
byM = {}
for i in valid:
    byM.setdefault(cal57[i][:7], []).append(i)
for j in range(35, len(months57)):
    win = months57[j - 35:j + 1]
    ii = [i for m in win for i in byM[m]]
    ww, tt, rr = w57[ii], tr57[ii], r57[ii]
    Cr = ww * rr + (1 - ww) * RF57 - ww * FEE57 - COST57 * tt
    wb = float(ww.mean())
    Bc = wb * rr + (1 - wb) * RF57 - wb * FEE57
    cm = to_monthly([cal57[i] for i in ii], Cr)
    bm = to_monthly([cal57[i] for i in ii], Bc)
    a = mstats([cm[m] for m in win], [0] * 36)
    c = mstats([bm[m] for m in win], [0] * 36)
    roll57.append([win[-1], a["cagr"] - c["cagr"], a["mdd"] - c["mdd"]])
U["l057"]["rolling"] = {"yearEnd": yearend(roll57), "episodes": episodes(roll57, 0.02, 0.03, "守", 0.02),
                        "note": "每个窗口的对照 Bc 用该窗口的平均仓位"}
U["l057"]["verdict"] = verdict({w: U["l057"]["windows"][w]["judge"] for w in ("2015", "2020")}, "守", None, None)
U["l057"]["currentTier"] = {"decisionMonth": "2026-10", "tier": tier["2026-10"], "z": z["2026-10"]}

# ================================================================ L-069 金银比 + VIX（逐笔）
G = json.loads((ROOT / "src/features/strategy-lab/data/gsr-half-silver.json").read_text())
ev = [{"signal": e["signal"], "buy": e["buy"], "sell": e["exits"]["fixed"]["sell"], "vix": e.get("vix"),
       "slv": e["exits"]["fixed"]["slv"]["return"], "spy": e["exits"]["fixed"]["spy"]["return"],
       "slvDd": e["exits"]["fixed"]["slv"]["drawdown"]} for e in G["events"]]
for e in ev:
    e["excess"] = e["slv"] - e["spy"]
allx = [e["excess"] for e in ev]
if abs(sum(e["slv"] for e in ev) / len(ev) - 7.0823162604656495) > 1e-9:
    stop("L-069 逐笔与 L-066 不符")
U["l069"] = {"events": ev, "windows": {}, "freq": "event", "end": G["end"]}
for w in WKEYS:
    xs = [e for e in ev if e["signal"] >= f"{w}-01-01"]
    if not xs:
        U["l069"]["windows"][w] = {"n": 0}
        continue
    ex = [e["excess"] for e in xs]
    U["l069"]["windows"][w] = {"n": len(xs), "slvMean": sum(e["slv"] for e in xs) / len(xs), "spyMean": sum(e["spy"] for e in xs) / len(xs),
                               "excessMean": sum(ex) / len(ex), "excessMedian": median(ex), "wins": sum(x > 0 for x in ex),
                               "slvDdMean": sum(e["slvDd"] for e in xs) / len(xs),
                               "judge": {"adv": sum(ex) / len(ex) > 0 and sum(x > 0 for x in ex) > len(ex) / 2, "other": True}}
wins_ = [e for e in ev if e["excess"] > 0]
loss_ = [e for e in ev if e["excess"] <= 0]
U["l069"]["episodes"] = {"lastGood": wins_[-1] if wins_ else None, "lastBad": loss_[-1] if loss_ else None}
n15 = U["l069"]["windows"]["2015"]["n"]
U["l069"]["verdict"] = verdict({w: U["l069"]["windows"][w]["judge"] for w in ("2015", "2020")}, "事件", None, None, short=n15 < 5)

# ================================================================ L-039 BTC K1（历史部分，至 2026-11-26）
BT = json.loads((HERE / "inputs/bitstamp_btcusd_daily.json").read_text())
bars = {r[0]: (float(r[1]) if r[1] not in (None, "") else None, float(r[2]), float(r[3])) for r in BT["rows"]}
D0 = date(2011, 8, 18)


def drange(a, b):
    out, d = [], a
    while d < b:
        out.append(d)
        d += timedelta(days=1)
    return out


# 趋势状态（L-039 trend()：按出现收盘的日子滚动 200 个收盘，收盘 ≥ 均值）
state, win200 = {}, []
for d in drange(D0, date(2026, 11, 27)):
    b = bars.get(d.isoformat())
    if b and b[1] is not None:
        win200.append(b[1])
        if len(win200) > 200:
            win200.pop(0)
        st = (200 * b[1] >= sum(win200)) if len(win200) == 200 else None
        state[d] = st
    else:
        state[d] = state.get(d - timedelta(days=1))


def unit_cost(d, mult=1):
    fee = 0.005 if d < date(2015, 3, 2) else 0.0025
    slip = 0.0025 if d.year == 2012 else 0.001
    return fee * mult, slip * mult


def btc_run(start, end, strategy):
    cal = drange(start, end)  # L-039：start … end−1 每天一笔收益（当日开盘到次日开盘）
    marks, trad = [], []
    for d in drange(start, end + timedelta(days=1)):
        b = bars.get(d.isoformat())
        if b and b[2] == 0 and b[1]:
            marks.append(b[1])
        elif b and b[0] and b[0] > 0:
            marks.append(b[0])
        else:
            stop(f"BTC 缺价 {d}")
        trad.append(bool(b and b[2] > 0 and b[0] and b[0] > 0))
    cash, qty, opened = 1.0, 0.0, False
    rets = []
    for i, d in enumerate(cal):
        p = marks[i]
        before = cash + qty * p
        if strategy == "B0":
            target = 1.0 if not opened else None
        else:
            target = 1.0 if state.get(d - timedelta(days=1)) is True else 0.0
        if trad[i] and target is not None:
            fee, slip = unit_cost(d)
            asset = qty * p
            eq = cash + asset
            demand = target * eq - asset
            if abs(demand) > eq * 1e-13:
                factor = (1 + slip) * (1 + fee) if demand > 0 else (1 - slip) * (1 - fee)
                notional = demand / (1 + target * (factor - 1))
                qty = qty + notional / p
                cash = cash - notional * factor
                if target == 0:
                    qty = 0.0
                if target == 1:
                    cash = 0.0
            opened = True
        after = cash + qty * marks[i + 1]
        rets.append(after / before - 1)
    return [d.isoformat() for d in cal], np.asarray(rets)


pubb = json.loads((R / "crypto-trend-2026-11-27/results.json").read_text())
bchk = {}
for key, (a, b, src) in {"history": (date(2012, 3, 5), date(2018, 1, 1), pubb["history"]["base"]),
                         "replay": (date(2018, 1, 1), date(2026, 11, 26), pubb["replay"]["BTC"])}.items():
    for s in ("K1", "B0"):
        _, rr = btc_run(a, b, s)
        st = dstats(rr, None, None, btc=True)
        bchk[f"{key}_{s}"] = {"cagr": st["cagr"], "mdd": -st["mdd"], "pub_cagr": src[s]["cagr"], "pub_mdd": src[s]["mdd"]}
RES["checks"]["btc_vs_L039"] = bchk
btc_diff = max(max(abs(v["mdd"] - v["pub_mdd"]) for v in bchk.values()),
               max(abs(v["cagr"] - v["pub_cagr"]) / max(1.0, abs(v["pub_cagr"])) for v in bchk.values()))
RES["checks"]["btc_maxdiff"] = btc_diff
BTC_OK = btc_diff <= 0.005
BD, K1r = btc_run(date(2012, 3, 5), date(2026, 11, 26), "K1")
_, B0r = btc_run(date(2012, 3, 5), date(2026, 11, 26), "B0")
U["l039"] = {"windows": {}, "freq": "D", "end": "2026-11-26", "reproduced": BTC_OK}
for w, a in (("2010", "2012-03-05"), ("2015", "2015-01-01"), ("2020", "2020-01-01"), ("2023", "2023-01-01")):
    i0 = BD.index(a)
    row = {"from": a, "to": "2026-11-26", "S": dstats(K1r[i0:], None, None, btc=True), "B": dstats(B0r[i0:], None, None, btc=True)}
    row["judge"] = judge(row["S"], row["B"], "守", 2.0)
    U["l039"]["windows"][w] = row
mk = to_monthly(BD, K1r)
mb = to_monthly(BD, B0r)
bms = sorted(mk)
rb = rolling(bms, mk, mb)
U["l039"]["rolling"] = {"yearEnd": yearend(rb), "episodes": episodes(rb, 0.02, 0.10, "守", 0.02)}
U["l039"]["verdict"] = verdict({w: U["l039"]["windows"][w]["judge"] for w in ("2015", "2020")}, "守", None, None)

# ================================================================ 汇总
ORDER = ["v22", "m13", "l037", "l026", "l042", "l055", "l078", "l004", "l062", "l057", "l069", "l039"]
RES["summary"] = {k: U[k]["verdict"] for k in ORDER}
RES["summary_e1"] = U["l055_e1"]["verdict"]


def clean(o):
    if isinstance(o, dict):
        return {k: clean(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)):
        return [clean(v) for v in o]
    if isinstance(o, (np.floating, float)):
        return None if not math.isfinite(float(o)) else round(float(o), 10)
    if isinstance(o, (np.integer,)):
        return int(o)
    if isinstance(o, (np.bool_,)):
        return bool(o)
    return o


(HERE / "results.json").write_text(json.dumps(clean(RES), ensure_ascii=False, indent=1))
print(json.dumps({"checks": clean(RES["checks"]), "summary": RES["summary"], "e1": RES["summary_e1"]}, ensure_ascii=False, indent=1))
