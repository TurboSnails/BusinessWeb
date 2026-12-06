#!/usr/bin/env python3
"""L-141 冻结前的口径核对与预期分布（只用已看过的历史；结果 → overlap.json，只存汇总，不存任何月度收益序列）。

1. 复现 L-077 K1 / K2 / 现行 B / 持有 H（KF 11 板块 S1、AQR 模拟管理期货、KF 大盘与现金，1987-01 至 2026-05）。
2. 复现 L-077 报告项「9 只板块 ETF 版 2000 年后 K1 只多 0.03 个百分点」（L-037 的 ETF 月末价，L-077 run.py etf_s1 原写法），
   再换成本研究冻结的 Yahoo 月末价（与 L-138 同一份文件）看价格来源的差别。
3. 逐项口径替换：板块 KF 11 → 9 只 SPDR ETF；大盘 KF → SPY；管理期货 AQR 模拟 → DBMF / KMLM 各半；现金 KF RF → BIL。
4. 前推口径的历史回放（拼接）：2000-01 至 2026-10、2010-01 至 2026-10；只有实盘品种的 2021-01 至 2026-10。
5. 判定公式（SPEC 第 5 节）在已看过的历史上滚动 36 / 60 个月回放：确认 / 不确定 / 不成立的比例。

本文件也是 check_formula.py 的 Python 一侧（第二实现）：组合用 L-077 modules.run_portfolio，S1 与判定在此独立写，
不 import 前推库。AQR 序列只在内存里用，不写盘。

用法：research-py/.venv/bin/python -I overlap.py
"""
from __future__ import annotations

import csv
import hashlib
import json
import math
import sys
from pathlib import Path

import numpy as np

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
# worktree 里没有的未入库文件（AQR 原始表、国债与黄金日线）改读主仓库同一相对路径（只读；SHA 照常由 modules.load() 核对）
MAIN = ROOT.parents[2] if (ROOT.parent.name == "worktrees" and ROOT.parents[1].name == ".claude") else ROOT
sys.path.insert(0, str(ROOT / "docs/research/strategy-optimize-2026-11-30"))
import modules as M  # noqa: E402


def load_modules():
    for k, p in list(M.P.items()):
        if not p.exists():
            alt = MAIN / p.relative_to(M.ROOT)
            if not alt.exists():
                M.stop(f"缺输入 {p}")
            M.P[k] = alt
    return M.load()


D = load_modules()
RF, MKT = D.RF, D.MKT
SEC_KF, MF_AQR = D.sleeves["SEC"], D.sleeves["MF"]
SECTORS = ["XLB", "XLE", "XLF", "XLI", "XLK", "XLP", "XLU", "XLV", "XLY"]
COST = 0.0005        # 套间成本，单边 0.05% × Σ|目标 − 漂移|（L-077 run_portfolio）
SEC_COST = 0.0005    # 板块部分内部换手成本（L-077 ETF 报告项写法；基金费率已含在复权价里，不另扣持有费）
MF_CAP = 0.15
LIVE_MF_FROM = "2021-01"   # DBMF 与 KMLM 都有完整月收益的第一个月
BIL_FROM = "2007-06"       # BIL 第一个完整月
REPLAY = ("2000-01", "2026-10")   # 档位（pageFinal）到 2026-09 信号月


def r6(x):
    return round(x, 6)


# ---------------------------------------------------------------- 输入
def load_etf():
    man = json.loads((HERE / "inputs/MANIFEST.json").read_text())
    p = HERE / "inputs/etf_month_end.json"
    if hashlib.sha256(p.read_bytes()).hexdigest() != man["etf_month_end.json"]:
        M.stop("etf_month_end.json SHA 不符")
    raw = json.loads(p.read_text())["series"]
    px, ret = {}, {}
    for s, rows in raw.items():
        last = {d[:7]: v for d, v in rows}
        ms = sorted(last)
        px[s] = last
        ret[s] = {b: last[b] / last[a] - 1 for a, b in zip(ms, ms[1:]) if M.add_month(a, 1) == b}
    return px, ret


PX, ETF = load_etf()
MF_LIVE = {m: (ETF["DBMF"][m] + ETF["KMLM"][m]) / 2 for m in M.months(LIVE_MF_FROM, "2026-11")}


# ---------------------------------------------------------------- S1（L-037 规则，9 只板块 ETF）
def s1_select(px, signal_months):
    """信号月 m 的 12−1 动量 = 月末价 P(m−1) / P(m−12) − 1（= m−11 … m−1 共 11 个月收益连乘），
    动量降序取前 3，同值按代码序（L-037 PREREG：先按代码 ASCII 序、再按动量稳定降序）。返回 {m: (picks, mom, gap34)}。"""
    out = {}
    for m in signal_months:
        a, b = M.add_month(m, -12), M.add_month(m, -1)
        mom = [px[s][b] / px[s][a] - 1 for s in SECTORS]
        order = sorted(range(len(SECTORS)), key=lambda i: (-mom[i], SECTORS[i]))
        out[m] = ([SECTORS[i] for i in order[:3]], mom, mom[order[2]] - mom[order[3]])
    return out


def sec_sleeve(ret, sel, hold, cost=SEC_COST):
    """持有月 t 等权持有 sel[t−1] 的 3 只；内部成本 cost × Σ|目标 − 上月漂移后权重|（9 只合计，首月 0）。
    返回 ({t: 净收益}, {t: 毛收益}, {t: 内部换手})。"""
    net, gross_d, to_d, drift = {}, {}, {}, None
    for t in hold:
        picks = sel[M.add_month(t, -1)][0]
        w = {s: (1 / 3 if s in picks else 0.0) for s in SECTORS}
        g = sum(w[s] * ret[s][t] for s in SECTORS)
        to = 0.0 if drift is None else sum(abs(w[s] - drift[s]) for s in SECTORS)
        net[t], gross_d[t], to_d[t] = g - cost * to, g, to
        drift = {s: w[s] * (1 + ret[s][t]) / (1 + g) for s in SECTORS}
    return net, gross_d, to_d


SIG_MS = M.months("1999-12", "2026-11")
SEL = s1_select(PX, SIG_MS)
SEC_ETF, SEC_ETF_GROSS, SEC_ETF_TO = sec_sleeve(ETF, SEL, M.months("2000-01", "2026-11"))


def etf_s1_l077(path):
    """L-077 run.py etf_s1 原写法（读 L-037 的 ETF 月末价 CSV），只用于复现 L-077 报告项。"""
    px = {}
    with open(path, newline="") as f:
        for rec in csv.DictReader(f):
            px[rec["month"]] = {k: (float(v) if v else None) for k, v in rec.items() if k != "month"}
    ms = sorted(px)
    ret = {b: {k: (px[b][k] / px[a][k] - 1) if px[a][k] and px[b][k] else None for k in SECTORS + ["SPY"]} for a, b in zip(ms, ms[1:])}
    em = [m for m in sorted(ret) if m >= "1999-01"]
    idx = [np.ones(9)]
    for m in em:
        idx.append(idx[-1] * (1 + np.array([ret[m][k] for k in SECTORS])))
    sel = {}
    for j, m in enumerate(em):
        pos = j + 1
        if pos - 12 < 0:
            continue
        mom = idx[pos - 1] / idx[pos - 12] - 1
        sel[m] = sorted(range(9), key=lambda i: (-mom[i], SECTORS[i]))[:3]
    hold = M.months("2000-01", "2026-09")
    W = np.zeros((len(hold), 9))
    for i, t in enumerate(hold):
        for k in sel[M.add_month(t, -1)]:
            W[i, k] = 1 / 3
    Rm = np.array([[ret[t][k] for k in SECTORS] for t in hold])
    gross = (W * Rm).sum(1)
    drift = W[:-1] * (1 + Rm[:-1])
    drift /= drift.sum(1, keepdims=True)
    net = gross - np.concatenate([[0.0], 0.0005 * np.abs(W[1:] - drift).sum(1)])
    return dict(zip(hold, net.tolist())), {t: ret[t]["SPY"] for t in hold}, {m: sorted(SECTORS[i] for i in v) for m, v in sel.items()}


# ---------------------------------------------------------------- 组合与判定（SPEC 第 1、5 节）
def tgt(w):
    """收益月 t 的目标权重（w = t−1 月末档位股票比例）。"""
    s = min(MF_CAP, r6(1 - w))
    return {"K2": {"SEC": w, "MF": s, "CASH": r6(1 - w - s)},
            "K1": {"SEC": w, "CASH": r6(1 - w)},
            "B": {"EQ": w, "CASH": r6(1 - w)}}


def portfolios(ms, sec, mf, eq, cash, wfn=None):
    wfn = wfn or D.w
    sl = {"SEC": sec, "MF": mf, "EQ": eq, "CASH": cash}
    out = {k: M.run_portfolio(ms, (lambda t, k=k: tgt(wfn(t))[k]), sl, COST) for k in ("K2", "K1", "B")}
    out["H"] = {t: eq[t] for t in ms}
    return out


def net_gain(cx, mx, cy, my):
    """年化多出的百分点 − 回撤多出的百分点（回撤按正数量级，变浅记负）：(cx − cy) − (|mx| − |my|)。"""
    return (cx - cy) - (-mx + my)


def judge(k2, b, h):
    """SPEC 第 5.3、5.4 节（输入为同一窗口的月净收益列表）。"""
    ck, cb, ch = M.cagr(k2), M.cagr(b), M.cagr(h)
    mk, mb, mh = M.mdd(k2), M.mdd(b), M.mdd(h)
    gh, gb = net_gain(ck, mk, ch, mh), net_gain(ck, mk, cb, mb)
    P1, P2, S1 = gh > 0, ck >= ch - 0.01, gb > 0
    if P1 and P2 and S1:
        v = "confirmed"
    elif ck < ch - 0.02 or gh < -0.01 or gb < -0.01:
        v = "rejected"
    else:
        v = "uncertain"
    return {"P1": P1, "P2": P2, "S1": S1, "v": v, "gainH": gh, "gainB": gb, "dCagrH": ck - ch, "dMddH": -mk + mh,
            "dCagrB": ck - cb, "dMddB": -mk + mb}


def st(series, ms, rf):
    s = M.stats(series, ms, rf)
    return {k: (round(float(v), 6) if k != "n" else v) for k, v in s.items()}


def dd_dates(series, ms):
    w, pk, pkm, best = 1.0, 1.0, M.add_month(ms[0], -1), (0.0, None, None)
    for t in ms:
        w *= 1 + series[t]
        if w > pk:
            pk, pkm = w, t
        d = w / pk - 1
        if d < best[0]:
            best = (d, pkm, t)
    return {"mdd": round(best[0], 6), "peak": best[1], "trough": best[2]}


def report(ms, sec, mf, eq, cash, rf=None):
    rf = rf or cash
    P = portfolios(ms, sec, mf, eq, cash)
    out = {"window": [ms[0], ms[-1], len(ms)]}
    for k in ("K2", "K1", "B", "H"):
        out[k] = st(P[k], ms, rf)
        out[k]["dd"] = dd_dates(P[k], ms)
    j = judge([P["K2"][t] for t in ms], [P["B"][t] for t in ms], [P["H"][t] for t in ms])
    out["judgeK2"] = {k: (round(v, 6) if isinstance(v, float) else v) for k, v in j.items()}
    j1 = judge([P["K1"][t] for t in ms], [P["B"][t] for t in ms], [P["H"][t] for t in ms])
    out["judgeK1_reportOnly"] = {k: (round(v, 6) if isinstance(v, float) else v) for k, v in j1.items()}
    return out, P


def rolling(ms_all, sec, mf, eq, cash, n):
    rows = []
    P_cache = None  # 每个窗口单独模拟（套间首月换手 0）；板块部分是连续序列
    for i in range(len(ms_all) - n + 1):
        ms = ms_all[i:i + n]
        P_cache = portfolios(ms, sec, mf, eq, cash)
        j = judge([P_cache["K2"][t] for t in ms], [P_cache["B"][t] for t in ms], [P_cache["H"][t] for t in ms])
        rows.append({"start": ms[0], "v": j["v"], "P1": j["P1"], "P2": j["P2"], "S1": j["S1"],
                     "gainH": round(j["gainH"], 4), "gainB": round(j["gainB"], 4), "dCagrH": round(j["dCagrH"], 4),
                     "dMddH": round(j["dMddH"], 4)})
    return rows


def tally(rows):
    t = {"confirmed": 0, "uncertain": 0, "rejected": 0}
    for r in rows:
        t[r["v"]] += 1
    return t


def summarize_rolling(rows, window):
    def sub(rs):
        return {"starts": len(rs), "tally": tally(rs), "P1": sum(r["P1"] for r in rs), "P2": sum(r["P2"] for r in rs),
                "S1": sum(r["S1"] for r in rs)}
    out = {"window": window, **sub(rows),
           "medianGainH": float(np.median([r["gainH"] for r in rows])) if rows else None,
           "medianGainB": float(np.median([r["gainB"] for r in rows])) if rows else None,
           "medianDCagrH": float(np.median([r["dCagrH"] for r in rows])) if rows else None,
           "uncertainBy": {"P2only": sum(1 for r in rows if r["v"] == "uncertain" and r["P1"] and r["S1"] and not r["P2"]),
                           "S1only": sum(1 for r in rows if r["v"] == "uncertain" and r["P1"] and r["P2"] and not r["S1"]),
                           "P1fail": sum(1 for r in rows if r["v"] == "uncertain" and not r["P1"])},
           "rejectedBy": {"cagr2": None}}
    out["since2010"] = sub([r for r in rows if r["start"] >= "2010-01"])
    return out


def path(r36, r60, since=None):
    v60 = {r["start"]: r["v"] for r in r60}
    t = {"confirmed": 0, "rejected": 0, "partial": 0}
    for r in r36:
        if r["start"] not in v60 or (since and r["start"] < since):
            continue
        v = r["v"] if r["v"] != "uncertain" else ("partial" if v60[r["start"]] == "uncertain" else v60[r["start"]])
        t[v] += 1
    return {"starts": sum(t.values()), "tally": t}


# ---------------------------------------------------------------- 前推口径的拼接序列（回放用）
SPL_MS = M.months(*REPLAY)
MF_SPL = {t: (MF_LIVE[t] if t >= LIVE_MF_FROM else MF_AQR[t]) for t in SPL_MS}
CASH_SPL = {t: (ETF["BIL"][t] if t >= BIL_FROM else RF[t]) for t in SPL_MS}
SPY = ETF["SPY"]


def corr_block(a, b, ms):
    x, y = [a[t] for t in ms], [b[t] for t in ms]
    return {"window": [ms[0], ms[-1], len(ms)], "corr": round(float(np.corrcoef(x, y)[0, 1]), 4),
            "cagrA": round(M.cagr(x), 4), "cagrB": round(M.cagr(y), 4),
            "volA": round(float(np.std(x, ddof=1) * math.sqrt(12)), 4), "volB": round(float(np.std(y, ddof=1) * math.sqrt(12)), 4),
            "mddA": round(M.mdd(x), 4), "mddB": round(M.mdd(y), 4),
            "meanAbsDiffMonthly": round(float(np.mean(np.abs(np.array(x) - np.array(y)))), 5)}


def main():
    out = {}
    ref = json.loads((ROOT / "docs/research/strategy-optimize-2026-11-30/results.json").read_text())

    # 1. 复现 L-077 主窗口
    MAIN_MS = M.months("1987-01", M.MF_END)
    rep, P_main = report(MAIN_MS, SEC_KF, MF_AQR, MKT, RF)
    rep["vsL077"] = {k: {"cagr": abs(M.cagr([P_main[k][t] for t in MAIN_MS]) - ref["main"][k]["cagr"]),
                         "mdd": abs(M.mdd([P_main[k][t] for t in MAIN_MS]) - ref["main"][k]["mdd"])}
                     for k in ("K2", "K1", "B", "H")}
    out["l077_reproduce"] = rep
    out["l077_post2010"], _ = report(M.months("2010-01", M.MF_END), SEC_KF, MF_AQR, MKT, RF)
    out["l077_post2000"], _ = report(M.months("2000-01", M.MF_END), SEC_KF, MF_AQR, MKT, RF)
    out["l077_crisis2008"] = {}
    CR = M.months("2007-06", "2009-12")
    Pc = portfolios(CR, SEC_KF, MF_AQR, MKT, RF)
    out["l077_crisis2008"] = {k: dd_dates(Pc[k], CR) for k in ("K2", "K1", "B", "H")}

    # 2. L-077 报告项「9 只板块 ETF 版」复现与价格来源
    sec_l037, spy_l037, sel_l037 = etf_s1_l077(ROOT / "docs/research/sector-rotation-2026-11-26/inputs/processed/etf_month_end_adjclose.csv")
    EW = M.months("2000-01", M.MF_END)
    P_kf = portfolios(EW, SEC_KF, MF_AQR, MKT, RF)
    P_e37 = portfolios(EW, sec_l037, MF_AQR, MKT, RF)
    P_e = portfolios(EW, SEC_ETF, MF_AQR, MKT, RF)
    ce = ref["report"]["etf"]
    g = {f"{k}_kf": M.cagr([P_kf[k][t] for t in EW]) for k in ("K1", "K2")}
    out["etf9"] = {
        "window": [EW[0], EW[-1], len(EW)],
        "l037Csv": {"K1": st(P_e37["K1"], EW, RF), "K2": st(P_e37["K2"], EW, RF), "B": st(P_e37["B"], EW, RF),
                    "diffVsL077": {"K1": abs(M.cagr([P_e37["K1"][t] for t in EW]) - ce["K1_etf"]["cagr"]),
                                   "K2": abs(M.cagr([P_e37["K2"][t] for t in EW]) - ce["K2_etf"]["cagr"]),
                                   "B": abs(M.cagr([P_e37["B"][t] for t in EW]) - ce["B"]["cagr"])}},
        "frozenYahoo": {"K1": st(P_e["K1"], EW, RF), "K2": st(P_e["K2"], EW, RF)},
        "kf": {"K1": st(P_kf["K1"], EW, RF), "K2": st(P_kf["K2"], EW, RF), "B": st(P_kf["B"], EW, RF)},
        "K1etfMinusB_l037": round(M.cagr([P_e37["K1"][t] for t in EW]) - M.cagr([P_e37["B"][t] for t in EW]), 6),
        "K1etfMinusB_frozen": round(M.cagr([P_e["K1"][t] for t in EW]) - M.cagr([P_e["B"][t] for t in EW]), 6),
        "K1kfMinusB": round(g["K1_kf"] - M.cagr([P_kf["B"][t] for t in EW]), 6),
        "K2kfMinusB": round(g["K2_kf"] - M.cagr([P_kf["B"][t] for t in EW]), 6),
        "K2etfMinusB_frozen": round(M.cagr([P_e["K2"][t] for t in EW]) - M.cagr([P_e["B"][t] for t in EW]), 6),
    }
    both = [m for m in sorted(sel_l037) if m in SEL and "1999-12" <= m <= "2026-09"]
    same = sum(1 for m in both if sel_l037[m] == sorted(SEL[m][0]))
    out["etf9"]["pickAgreementL037vsFrozen"] = {"signalMonths": len(both), "identical": same,
                                                "differ": [m for m in both if sel_l037[m] != sorted(SEL[m][0])]}
    out["etf9"]["sleeveCorrL037vsFrozen"] = corr_block(sec_l037, SEC_ETF, M.months("2000-01", "2026-09"))

    # 3. 逐项口径对比
    W_S = M.months("2000-01", "2026-09")
    out["sleeves"] = {
        "sec_KF_vs_ETF": corr_block(SEC_KF, SEC_ETF, W_S),
        "mkt_KF_vs_SPY": corr_block(MKT, SPY, W_S),
        "rf_KF_vs_BIL": corr_block(RF, ETF["BIL"], M.months(BIL_FROM, "2026-09")),
        "mf_AQR_vs_live": corr_block(MF_AQR, MF_LIVE, M.months(LIVE_MF_FROM, M.MF_END)),
        "etfSelection": {
            "signalMonths": len(SIG_MS), "firstSignal": SIG_MS[0],
            "minGap34": round(min(v[2] for v in SEL.values()), 8),
            "avgTurnoverSleeve": round(float(np.mean([SEC_ETF_TO[t] for t in M.months("2000-02", "2026-11")])), 4),
            "pickShare": {s: round(sum(1 for m in SIG_MS if s in SEL[m][0]) / len(SIG_MS), 4) for s in SECTORS},
            "latest": {m: SEL[m][0] for m in SIG_MS[-6:]},
        },
    }
    W = M.months(LIVE_MF_FROM, M.MF_END)
    variants = {
        "orig": (SEC_KF, MF_AQR, MKT, RF, RF),
        "secSwap": (SEC_ETF, MF_AQR, MKT, RF, RF),
        "mfSwap": (SEC_KF, MF_LIVE, MKT, RF, RF),
        "eqCashSwap": (SEC_KF, MF_AQR, SPY, ETF["BIL"], ETF["BIL"]),
        "live": (SEC_ETF, MF_LIVE, SPY, ETF["BIL"], ETF["BIL"]),
    }
    out["swaps2021"] = {}
    for k, (sec, mf, eq, cash, rf) in variants.items():
        r, _ = report(W, sec, mf, eq, cash, rf)
        out["swaps2021"][k] = r
    P_o = portfolios(W, SEC_KF, MF_AQR, MKT, RF)
    P_l = portfolios(W, SEC_ETF, MF_LIVE, SPY, ETF["BIL"])
    out["swaps2021"]["K2_live_vs_orig"] = corr_block(P_o["K2"], P_l["K2"], W)
    out["swaps2000_secOnly"] = {"orig": out["l077_post2000"], "secSwap": report(EW, SEC_ETF, MF_AQR, MKT, RF)[0]}

    # 4. 前推口径的历史回放（拼接：MF 2021 前 AQR 模拟、现金 2007-06 前 KF RF）
    out["replay"] = {}
    for tag, (a, b) in {"since2000": REPLAY, "since2010": ("2010-01", REPLAY[1])}.items():
        out["replay"][tag], _ = report(M.months(a, b), SEC_ETF, MF_SPL, SPY, CASH_SPL)
    LIVE_MS = M.months(LIVE_MF_FROM, REPLAY[1])
    out["replay"]["liveOnly2021"], _ = report(LIVE_MS, SEC_ETF, MF_LIVE, SPY, ETF["BIL"])
    Pc = portfolios(CR, SEC_ETF, MF_SPL, SPY, CASH_SPL)
    out["replay"]["crisis2008"] = {k: dd_dates(Pc[k], CR) for k in ("K2", "K1", "B", "H")}
    out["replay"]["splice"] = {"mfAqrUntil": M.add_month(LIVE_MF_FROM, -1), "cashRfUntil": M.add_month(BIL_FROM, -1),
                               "secCost": SEC_COST, "portfolioCost": COST}

    # 5. 预期分布（滚动 36 / 60 个月）
    out["rolling"] = {}
    sets = {"replay": (SPL_MS, SEC_ETF, MF_SPL, SPY, CASH_SPL),
            "l077": (MAIN_MS, SEC_KF, MF_AQR, MKT, RF),
            "live": (LIVE_MS, SEC_ETF, MF_LIVE, SPY, ETF["BIL"])}
    rows_by = {}
    for tag, (ms, sec, mf, eq, cash) in sets.items():
        for n in (36, 60):
            rows = rolling(ms, sec, mf, eq, cash, n) if len(ms) >= n else []
            rows_by[(tag, n)] = rows
            out["rolling"][f"{tag}_{n}"] = summarize_rolling(rows, [ms[0], ms[-1]])
        out["rolling"][f"{tag}_path"] = path(rows_by[(tag, 36)], rows_by[(tag, 60)])
        out["rolling"][f"{tag}_path"]["since2010"] = path(rows_by[(tag, 36)], rows_by[(tag, 60)], "2010-01")
    r = rows_by[("replay", 36)]
    out["rolling"]["replay_36"]["rejectedStarts"] = [x["start"] for x in r if x["v"] == "rejected"]
    out["rolling"]["replay_36"]["confirmedStarts"] = [x["start"] for x in r if x["v"] == "confirmed"]
    out["rolling"]["replay_36"]["rejectedReasons"] = {
        "cagrBelowH2": sum(1 for x in r if x["v"] == "rejected" and x["dCagrH"] < -0.02),
        "gainHbelow1": sum(1 for x in r if x["v"] == "rejected" and x["gainH"] < -0.01),
        "gainBbelow1": sum(1 for x in r if x["v"] == "rejected" and x["gainB"] < -0.01),
    }
    out["rolling"]["live_36"]["rows"] = rows_by[("live", 36)]
    out["rolling"]["replay_36"].pop("rejectedBy", None)
    for k in out["rolling"]:
        if isinstance(out["rolling"][k], dict):
            out["rolling"][k].pop("rejectedBy", None)

    out["startState"] = {"tiers": {m: D.TIER[m] for m in sorted(D.TIER)[-6:]}, "picks": {m: SEL[m][0] for m in SIG_MS[-6:]}}
    (HERE / "overlap.json").write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
    show = {k: out[k] for k in ("etf9", "sleeves")}
    print(json.dumps(show, ensure_ascii=False)[:4000])
    for k in ("l077_reproduce", "l077_post2010", "l077_post2000", "l077_crisis2008"):
        print(k, json.dumps(out[k], ensure_ascii=False)[:1500])
    for k, v in out["swaps2021"].items():
        print("swap", k, json.dumps(v, ensure_ascii=False)[:900])
    for k, v in out["replay"].items():
        print("replay", k, json.dumps(v, ensure_ascii=False)[:1500])
    for k, v in out["rolling"].items():
        print("rolling", k, json.dumps({kk: vv for kk, vv in v.items() if kk not in ("rows", "confirmedStarts")}, ensure_ascii=False))


if __name__ == "__main__":
    main()
