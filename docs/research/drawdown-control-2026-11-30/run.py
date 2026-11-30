#!/usr/bin/env python3
"""L-105 主实现：按自己账户回撤减仓（C1 回撤止损、C2 棘轮 CPPI），叠加在 v2.2（不借钱）上。

口径见 SPEC.md（预注册 29e28999）。用法（worktree 根目录）：
  /Users/hassan/WorkSpace/workspace/gupiaoWS/BusinessWeb/research-py/.venv/bin/python -I docs/research/drawdown-control-2026-11-30/run.py
输出本目录 results.json（只含汇总统计，不写月度序列）。
"""
from __future__ import annotations

import gzip
import json
import math
import sys
from pathlib import Path

import numpy as np

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
MAIN_REPO = Path("/Users/hassan/WorkSpace/workspace/gupiaoWS/BusinessWeb")
sys.path.insert(0, str(ROOT / "docs/research/strategy-optimize-2026-11-30"))
import modules as M  # noqa: E402

if not M.P["aqr"].exists():  # worktree 没有未入库的 AQR 原始文件：只读主仓库同名文件，SHA 由 load() 核对
    M.P["aqr"] = MAIN_REPO / "data-raw/managed-futures/raw/aqr-Time-Series-Momentum-Factors-Monthly.xlsx"

D = M.load()
MKT, RF = D.MKT, D.RF
INP = json.loads((HERE / "inputs.json").read_text())
K_VT = {m: v["k"] for m, v in INP["vt3"].items()}
BREAK = D.signals["SPX_BREAK"]

MAIN = M.months("1973-02", "2026-09")
H1, H2 = M.months("1973-02", "1999-11"), M.months("1999-12", "2026-09")
RECENT = M.months("2015-01", "2026-09")
SEG = {"2020+": M.months("2020-01", "2026-09"), "2023+": M.months("2023-01", "2026-09")}
COST = 0.0005
TIERS = ["defense", "lean-defense", "neutral", "lean-offense", "offense"]
assert len(MAIN) == 644 and len(H1) == len(H2) == 322


# ---------------------------------------------------------------- 引擎
def engine(ms, share_fn, cost=COST, mkt=None, cash=None):
    """逐月循环（与 modules.run_portfolio 同一公式）。share_fn(i, t, V, Vhist) → 股票比例。

    V 为截至上月末的净值列表（V[0] = 1 为起点，V[i] = 第 i 个月末）。返回 (净收益 dict, 股票比例 list, 换手 list)。
    """
    mkt = mkt or MKT
    cash = cash or RF
    V, out, shares, tos, drift = [1.0], {}, [], [], None
    for i, t in enumerate(ms):
        e = share_fn(i, t, V)
        if e < -1e-12 or e > 1 + 1e-12:
            M.stop(f"{t} 股票比例 {e}")
        rm, rc = mkt[t], cash[t]
        gross = e * rm + (1 - e) * rc
        to = 0.0 if drift is None else abs(e - drift[0]) + abs((1 - e) - drift[1])
        net = gross - cost * to
        G = 1 + gross
        drift = (e * (1 + rm) / G, (1 - e) * (1 + rc) / G)
        out[t] = net
        shares.append(e)
        tos.append(to)
        V.append(V[-1] * (1 + net))
    return out, shares, tos


def w_of(lag):
    return lambda t: D.w(t, lag)


def rule_static(wfun):
    return lambda i, t, V: wfun(t)


class C1Rule:
    """回撤止损：DD ≤ −X 进保护，DD > −Y 恢复；保护时 min(w, floor)。readings 用 t−lag 月末。"""

    def __init__(self, wfun, X=0.10, Y=0.05, floor=0.30, lag=1, protect_fn=None, ref_V=None, reentry=None):
        self.wfun, self.X, self.Y, self.floor, self.lag = wfun, X, Y, floor, lag
        self.protect_fn = protect_fn  # 保护时的股票比例函数（默认 min(w, floor)）
        self.ref_V = ref_V  # 若给出：触发看这条净值（X5 看 B 的账户），而不是自己的
        self.reentry = reentry  # "kl"：保护时上月大盘收益 ≥ 0 即恢复（X1）
        self.state, self.states = False, []

    def __call__(self, i, t, V):
        j = i - (self.lag - 1)  # 读数用第 j 个月末（j ≤ 0 视为起点）
        src = self.ref_V if self.ref_V is not None else V
        if j >= 1:
            pk = max(src[:j + 1])
            dd = src[j] / pk - 1
        else:
            dd = 0.0
        if not self.state and dd <= -self.X:
            self.state = True
        elif self.state:
            if self.reentry == "kl":
                if MKT[M.add_month(t, -self.lag)] >= 0:
                    self.state = False
            elif dd > -self.Y:
                self.state = False
        self.states.append(self.state)
        w = self.wfun(t)
        if self.state:
            return self.protect_fn(t, w) if self.protect_fn else min(w, self.floor)
        return w


class C2Rule:
    """棘轮 CPPI：F = f × Q（Q 为保护高点，击穿时重置为当时净值）；cap = clip(m(1 − F/V), 0, 1)。"""

    def __init__(self, wfun, f=0.80, m=5.0, lag=1):
        self.wfun, self.f, self.m, self.lag = wfun, f, m, lag
        self.Q = [1.0]  # Q[n] = 第 n 个月末的保护高点
        self.caps, self.breaches = [], []

    def __call__(self, i, t, V):
        # 补齐 Q 到第 i 个月末（V 已有 i+1 个点）
        while len(self.Q) < len(V):
            n = len(self.Q)
            self.Q.append(max(self.Q[-1], V[n]))
        j = max(0, i - (self.lag - 1))
        if V[j] <= self.f * self.Q[j] + 1e-15:
            self.breaches.append(t)
            self.Q[j] = V[j]
            for n in range(j + 1, len(self.Q)):
                self.Q[n] = max(self.Q[n - 1], V[n])
        cap = max(0.0, min(1.0, self.m * (1 - self.f * self.Q[j] / V[j])))
        self.caps.append(cap)
        return min(self.wfun(t), cap)


# ---------------------------------------------------------------- 统计
def st(series, ms, rf=None):
    s = M.stats(series, ms, rf or RF)
    return s


def mdd_detail(series, ms):
    w, pk, pkm, dd, best = 1.0, 1.0, None, 0.0, (0.0, None, None)
    for t in ms:
        w *= 1 + series[t]
        if w > pk:
            pk, pkm = w, t
        d = w / pk - 1
        if d < best[0]:
            best = (d, pkm, t)
    return {"mdd": best[0], "peak": best[1], "trough": best[2]}


def holm(ps):
    order = sorted(range(len(ps)), key=lambda k: ps[k])
    adj, run = [0.0] * len(ps), 0.0
    for r, k in enumerate(order):
        run = max(run, min(1.0, ps[k] * (len(ps) - r)))
        adj[k] = run
    return adj


def summary(name, res, ms):
    series, shares, tos = res
    s = st(series, ms)
    s.update(mdd_detail(series, ms))
    s["avgShare"] = float(np.mean(shares))
    s["turnoverPerYear"] = float(np.sum(tos) / (len(ms) / 12))
    return s


# ---------------------------------------------------------------- 组合构造
def build_all(ms, lag=1, cost=COST):
    wf = w_of(lag)
    B = engine(ms, rule_static(wf), cost)
    c1 = C1Rule(wf, lag=lag)
    C1 = engine(ms, c1, cost)
    c2 = C2Rule(wf, lag=lag)
    C2 = engine(ms, c2, cost)
    return {"B": B, "C1": C1, "C2": C2, "_c1": c1, "_c2": c2}


def H_series(ms):
    return {t: MKT[t] for t in ms}


def window_block(ms):
    R = build_all(ms)
    out = {k: summary(k, R[k], ms) for k in ("B", "C1", "C2")}
    out["H"] = st(H_series(ms), ms)
    out["H"].update(mdd_detail(H_series(ms), ms))
    return out, R


# ---------------------------------------------------------------- 主窗口
results = {"meta": {"study": "L-105", "spec": "29e28999", "main": [MAIN[0], MAIN[-1]], "cost": COST,
                    "reconcileMaxDiff": D.extra["reconcile"]["maxDiff"], "inputsSha": INP["sourceSha256AtRead"]}}

main_stats, R = window_block(MAIN)
# 核对：B 与 modules.run_portfolio 一致
B_rp = M.run_portfolio(MAIN, lambda t: {"MKT": D.w(t), "CASH": 1 - D.w(t)}, {"MKT": MKT, "CASH": RF})
diffB = max(abs(B_rp[t] - R["B"][0][t]) for t in MAIN)
if diffB > 1e-12:
    M.stop(f"B 与 run_portfolio 不一致 {diffB}")
results["meta"]["B_vs_run_portfolio"] = diffB

wB = [D.w(t) for t in MAIN]
aB = float(np.mean(wB))
comparators = {}
for c in ("C1", "C2"):
    a = float(np.mean(R[c][1]))
    K = engine(MAIN, lambda i, t, V, a=a: a)
    Bs = engine(MAIN, lambda i, t, V, a=a: D.w(t) * a / aB)
    comparators[c] = {"K": summary("K", K, MAIN), "Bs": summary("Bs", Bs, MAIN), "share": a}
VT3 = engine(MAIN, lambda i, t, V: D.w(t) * K_VT[M.add_month(t, -1)])
main_stats["VT3"] = summary("VT3", VT3, MAIN)
results["main"] = main_stats
results["comparators"] = comparators

# ---------------------------------------------------------------- 门槛
def dd_gate(c, s, b):
    return s[c]["mdd"] - s["B"]["mdd"], s[c]["cagr"] - s["B"]["cagr"]


gates = {}
halves = {}
for nm, ms in (("H1", H1), ("H2", H2), ("R6", RECENT), *SEG.items()):
    halves[nm], _ = window_block(ms)
    halves[nm]["VT3"] = summary("VT3", engine(ms, lambda i, t, V: D.w(t) * K_VT[M.add_month(t, -1)]), ms)
results["windows"] = halves

LATE = M.months("1973-03", "2026-09")  # CLARIFY-1：档位从 1973-01 起，t−2 读数最早用于 1973-03
late = build_all(LATE, lag=2)
late_s = {k: summary(k, late[k], LATE) for k in ("B", "C1", "C2")}
cost2 = build_all(MAIN, cost=0.001)
cost2_s = {k: summary(k, cost2[k], MAIN) for k in ("B", "C1", "C2")}
results["late"] = late_s
results["cost2"] = cost2_s

# R3 安慰剂
N = len(MAIN)
states = {"C1": R["_c1"].states, "C2": R["_c2"].caps}
placebo = {}
for c in ("C1", "C2"):
    seq = states[c]
    actual = main_stats[c]["mdd"]
    vals = []
    for tau in range(12, N - 12 + 1):
        sh = [seq[(i - tau) % N] for i in range(N)]
        if c == "C1":
            fn = lambda i, t, V, sh=sh: min(D.w(t), 0.30) if sh[i] else D.w(t)
        else:
            fn = lambda i, t, V, sh=sh: min(D.w(t), sh[i])
        r = engine(MAIN, fn)[0]
        vals.append(M.mdd([r[t] for t in MAIN]))
    ge = sum(v >= actual - 1e-15 for v in vals)
    placebo[c] = {"n": len(vals), "actualMdd": actual, "ge": ge, "p": (1 + ge) / (1 + len(vals)),
                  "median": float(np.median(vals)), "p90": float(np.percentile(vals, 90))}
adj = holm([placebo["C1"]["p"], placebo["C2"]["p"]])
placebo["C1"]["holm"], placebo["C2"]["holm"] = adj
results["placebo"] = placebo

# R4 危机段（H 自高点回撤 ≥ 15%）
def episodes(ms, thr=0.15):
    v, pk, pki, eps, cur = 1.0, 1.0, -1, [], None
    vals = []
    for t in ms:
        v *= 1 + MKT[t]
        vals.append(v)
    pk, pki, i = 1.0, -1, 0
    out = []
    while i < len(ms):
        if vals[i] >= pk:
            pk, pki = vals[i], i
            i += 1
            continue
        # 进入回撤：找收复点
        j = i
        trough = vals[i]
        while j < len(ms) and vals[j] < pk:
            trough = min(trough, vals[j])
            j += 1
        if trough / pk - 1 <= -thr:
            out.append({"start": ms[pki + 1] if pki + 1 < len(ms) else ms[i], "end": ms[min(j, len(ms) - 1)],
                        "depth": trough / pk - 1, "months": ms[pki + 1:min(j, len(ms) - 1) + 1]})
        i = j
    return out


EPS = episodes(MAIN)
r4, ep_table = {}, []
for ep in EPS:
    row = {"start": ep["start"], "end": ep["end"], "hDepth": ep["depth"]}
    for k, ser in (("H", H_series(MAIN)), ("B", R["B"][0]), ("C1", R["C1"][0]), ("C2", R["C2"][0]), ("VT3", VT3[0])):
        row[k] = M.cum([ser[t] for t in ep["months"]])
    for c in ("C1", "C2"):
        row[f"{c}_logdiff"] = sum(math.log(1 + R[c][0][t]) - math.log(1 + R["B"][0][t]) for t in ep["months"])
    ep_table.append(row)
for c in ("C1", "C2"):
    best = max(range(len(EPS)), key=lambda k: ep_table[k][f"{c}_logdiff"])
    drop = set(EPS[best]["months"])
    keep = [t for t in MAIN if t not in drop]
    mc = M.mdd([R[c][0][t] for t in keep])
    mb = M.mdd([R["B"][0][t] for t in keep])
    r4[c] = {"dropped": [EPS[best]["start"], EPS[best]["end"]], "mddC": mc, "mddB": mb, "diff": mc - mb}
results["episodes"] = ep_table
results["r4"] = r4


def gate_eval(c):
    s = main_stats
    g = {}
    d_mdd, d_cagr = dd_gate(c, s, None)
    g["D1"] = {"value": d_mdd, "pass": d_mdd >= 0.03 - 1e-12}
    g["D2"] = {"value": d_cagr, "pass": d_cagr >= -0.005 - 1e-12}
    kc = comparators[c]["K"]["cagr"]
    g["D3"] = {"value": s[c]["cagr"] - kc, "kCagr": kc, "pass": s[c]["cagr"] > kc}
    r1 = {}
    ok = True
    for h in ("H1", "H2"):
        dm = halves[h][c]["mdd"] - halves[h]["B"]["mdd"]
        dc = halves[h][c]["cagr"] - halves[h]["B"]["cagr"]
        r1[h] = {"dMdd": dm, "dCagr": dc}
        ok = ok and dm > 0 and dc >= -0.010 - 1e-12
    g["R1"] = {**r1, "pass": ok}
    dm, dc = late_s[c]["mdd"] - late_s["B"]["mdd"], late_s[c]["cagr"] - late_s["B"]["cagr"]
    g["R2"] = {"dMdd": dm, "dCagr": dc, "pass": dm >= 0.03 - 1e-12 and dc >= -0.005 - 1e-12}
    g["R3"] = {"p": placebo[c]["p"], "holm": placebo[c]["holm"], "pass": placebo[c]["holm"] <= 0.10}
    g["R4"] = {**r4[c], "pass": r4[c]["diff"] > 0}
    dm, dc = cost2_s[c]["mdd"] - cost2_s["B"]["mdd"], cost2_s[c]["cagr"] - cost2_s["B"]["cagr"]
    g["R5"] = {"dMdd": dm, "dCagr": dc, "pass": dm >= 0.03 - 1e-12 and dc >= -0.005 - 1e-12}
    dm = halves["R6"][c]["mdd"] - halves["R6"]["B"]["mdd"]
    dc = halves["R6"][c]["cagr"] - halves["R6"]["B"]["cagr"]
    g["R6"] = {"dMdd": dm, "dCagr": dc, "pass": dm > 0 and dc >= -0.010 - 1e-12}
    main_ok = all(g[k]["pass"] for k in ("D1", "D2", "D3"))
    rob_ok = all(g[k]["pass"] for k in ("R1", "R2", "R3", "R4", "R5", "R6"))
    verdict = "历史未证伪" if main_ok and rob_ok else ("部分成立（历史）" if main_ok else "不通过")
    return g, verdict


for c in ("C1", "C2"):
    g, v = gate_eval(c)
    gates[c] = {"gates": g, "verdict": v}
results["gates"] = gates


# ---------------------------------------------------------------- 增量检验
E_trend = {t for t in MAIN if BREAK[M.add_month(t, -1)]}
E_vol = {t for t in MAIN if K_VT[M.add_month(t, -1)] < 1}
E = E_trend | E_vol
E_def = {t for t in MAIN if D.w(t) <= 0.50}


def overlap_block(shares):
    Dc = {t for t, e in zip(MAIN, shares) if e < D.w(t) - 1e-12}
    n = len(Dc)

    def rate(S):
        return len(Dc & S) / n if n else None

    return Dc, {"nDerisk": n, "overlapE": rate(E), "baseE": len(E) / len(MAIN),
                "overlapTrend": rate(E_trend), "baseTrend": len(E_trend) / len(MAIN),
                "overlapVol": rate(E_vol), "baseVol": len(E_vol) / len(MAIN),
                "overlapDef": rate(E_def), "baseDef": len(E_def) / len(MAIN)}


incr = {}
for c in ("C1", "C2"):
    shares = R[c][1]
    Dc, ob = overlap_block(shares)
    ob["lift"] = ob["overlapE"] / ob["baseE"] if ob["overlapE"] is not None else None
    eC = dict(zip(MAIN, shares))
    ov = engine(MAIN, lambda i, t, V: eC[t] if (t in Dc and t in E) else D.w(t))[0]
    nw = engine(MAIN, lambda i, t, V: eC[t] if (t in Dc and t not in E) else D.w(t))[0]
    mB = main_stats["B"]["mdd"]
    cB = main_stats["B"]["cagr"]
    delta = main_stats[c]["mdd"] - mB
    d_ov = M.mdd([ov[t] for t in MAIN]) - mB
    d_nw = M.mdd([nw[t] for t in MAIN]) - mB
    cg_ov = M.cagr([ov[t] for t in MAIN]) - cB
    cg_nw = M.cagr([nw[t] for t in MAIN]) - cB
    n1 = main_stats[c]["mdd"] - comparators[c]["Bs"]["mdd"]
    vt = main_stats["VT3"]
    dominated = vt["cagr"] >= main_stats[c]["cagr"] and vt["mdd"] >= main_stats[c]["mdd"]
    N1, N2 = n1 >= 0.01 - 1e-12, not dominated
    N3 = delta > 0 and d_ov < 0.5 * delta
    reasons = []
    if not N1:
        reasons.append("同平均仓位下（v2.2 按比例缩仓）回撤没有浅 1 个百分点以上")
    if not N2:
        reasons.append("被波动率目标 VT3 支配（年化不低、回撤不深）")
    if not N3:
        reasons.append("没有回撤改善" if delta <= 0 else "回撤改善主要来自与趋势 / 波动信号重合的月份")
    incr[c] = {**ob, "deltaMdd": delta, "ovDeltaMdd": d_ov, "newDeltaMdd": d_nw, "ovDeltaCagr": cg_ov,
               "newDeltaCagr": cg_nw, "N1": {"value": n1, "pass": N1}, "N2": {"dominated": dominated, "pass": N2},
               "N3": {"pass": N3}, "newEvidence": N1 and N2 and N3, "reasons": reasons}
results["increment"] = incr

# ---------------------------------------------------------------- 报告：反弹代价
WIN = {"跌 1987": ("1987-09", "1987-11"), "涨 1987–88": ("1987-12", "1988-11"),
       "跌 2007–09": ("2007-11", "2009-02"), "涨 2009–10": ("2009-03", "2010-02"),
       "跌 2020": ("2020-01", "2020-03"), "涨 2020–21": ("2020-04", "2021-03")}
idx = {t: i for i, t in enumerate(MAIN)}
SER = {"H": (H_series(MAIN), [1.0] * N), "B": (R["B"][0], R["B"][1]), "C1": (R["C1"][0], R["C1"][1]),
       "C2": (R["C2"][0], R["C2"][1]), "VT3": (VT3[0], VT3[1])}
rebound = {}
for nm, (a, b) in WIN.items():
    ms = M.months(a, b)
    rebound[nm] = {k: {"cum": M.cum([s[t] for t in ms]), "avgShare": float(np.mean([sh[idx[t]] for t in ms]))}
                   for k, (s, sh) in SER.items()}
results["rebound"] = rebound

# ---------------------------------------------------------------- 报告：路径依赖
def path_dist(L):
    starts = M.months("1973-02", M.add_month("2026-09", -(L - 1)))
    out = {}
    for c in ("C1", "C2"):
        dm, dc = [], []
        for s in starts:
            ms = M.months(s, M.add_month(s, L - 1))
            wf = w_of(1)
            b = engine(ms, rule_static(wf))[0]
            x = engine(ms, C1Rule(wf) if c == "C1" else C2Rule(wf))[0]
            dm.append(M.mdd([x[t] for t in ms]) - M.mdd([b[t] for t in ms]))
            dc.append(M.cagr([x[t] for t in ms]) - M.cagr([b[t] for t in ms]))
        dm, dc = np.array(dm), np.array(dc)
        q = [10, 25, 50, 75, 90]
        out[c] = {"n": len(starts), "dMdd": dict(zip(map(str, q), np.percentile(dm, q).tolist())),
                  "dCagr": dict(zip(map(str, q), np.percentile(dc, q).tolist())),
                  "shareMddBetter": float(np.mean(dm > 1e-12)), "shareMdd3": float(np.mean(dm >= 0.03 - 1e-12)),
                  "shareCagrOk": float(np.mean(dc >= -0.005 - 1e-12)), "worstDMdd": float(dm.min()),
                  "worstDCagr": float(dc.min())}
    return out


results["path"] = {"120": path_dist(120), "60": path_dist(60)}

# ---------------------------------------------------------------- 报告：触发统计
def spans(flags):
    out, cur = [], None
    for t, f in zip(MAIN, flags):
        if f and cur is None:
            cur = [t, t]
        elif f:
            cur[1] = t
        elif cur is not None:
            out.append(cur)
            cur = None
    if cur:
        out.append(cur)
    return out


c1s = R["_c1"].states
c2b = [e < D.w(t) - 1e-12 for t, e in zip(MAIN, R["C2"][1])]
results["triggers"] = {
    "C1": {"spans": spans(c1s), "protectMonths": int(sum(c1s)),
           "switchesPerYear": sum(1 for a, b in zip(c1s, c1s[1:]) if a != b) / (N / 12)},
    "C2": {"breaches": R["_c2"].breaches, "capBindsMonths": int(sum(c2b)), "bindSpans": spans(c2b),
           "switchesPerYear": sum(1 for a, b in zip(c2b, c2b[1:]) if a != b) / (N / 12)},
}
results["gapMonths"] = [(t, MKT[t]) for t in M.months("1940-01", "2026-09") if MKT[t] < -0.20]

# ---------------------------------------------------------------- 探索
def tier_down(t, w):
    i = TIERS.index(D.tier(t))
    return M.SHARE[TIERS[max(0, i - 1)]]


wf = w_of(1)
one = lambda t: 1.0
explore_rules = {
    "X1": lambda: C1Rule(wf, reentry="kl"),
    "X2": lambda: C1Rule(wf, X=0.15, Y=0.075),
    "X3": lambda: C1Rule(wf, X=0.05, Y=0.025),
    "X4": lambda: C1Rule(wf, protect_fn=tier_down),
    "X6": lambda: C2Rule(wf, m=3.0),
    "X7": lambda: C2Rule(wf, f=0.75, m=4.0),
    "X8": lambda: C2Rule(wf, f=0.85, m=5.0),
    "X9": lambda: C1Rule(one),
    "X10": lambda: C2Rule(one),
}


def x5_series(ms):
    b = engine(ms, rule_static(wf))[0]
    Vb = [1.0]
    for t in ms:
        Vb.append(Vb[-1] * (1 + b[t]))
    return C1Rule(wf, ref_V=Vb)


class X11Rule(C1Rule):
    def __call__(self, i, t, V):
        e = super().__call__(i, t, V)
        return min(e, D.w(t) * K_VT[M.add_month(t, -1)])


def explore_run(key, ms):
    if key == "X5":
        rule = x5_series(ms)
    elif key == "X11":
        rule = X11Rule(wf)
    else:
        rule = explore_rules[key]()
    return engine(ms, rule)


explore = {}
for key in [f"X{i}" for i in range(1, 12)]:
    res = explore_run(key, MAIN)
    s = summary(key, res, MAIN)
    row = {"cagr": s["cagr"], "mdd": s["mdd"], "sharpe": s["sharpe"], "avgShare": s["avgShare"],
           "dCagr": s["cagr"] - main_stats["B"]["cagr"], "dMdd": s["mdd"] - main_stats["B"]["mdd"]}
    for nm, ms in (("H1", H1), ("H2", H2), ("R6", RECENT)):
        r = explore_run(key, ms)[0]
        b = engine(ms, rule_static(wf))[0]
        row[f"{nm}_dMdd"] = M.mdd([r[t] for t in ms]) - M.mdd([b[t] for t in ms])
        row[f"{nm}_dCagr"] = M.cagr([r[t] for t in ms]) - M.cagr([b[t] for t in ms])
    _, ob = overlap_block(res[1])
    row["overlapE"] = ob["overlapE"]
    row["nDerisk"] = ob["nDerisk"]
    explore[key] = row
results["explore"] = explore

# ---------------------------------------------------------------- 可选：沪深 300 全收益（只报告）
def cn_block():
    L092 = json.loads(gzip.decompress((ROOT / "docs/research/etf-rotation-cn-2026-11-30/inputs.json.gz").read_bytes()))
    L082 = json.loads((ROOT / "docs/research/money-credit-cn-2026-11-30/inputs.json").read_text())
    h = {d: float(v) for d, v, *_ in L092["csi_H00300"] if d != "2018-06-18"}
    cal = sorted(h)
    shib = sorted((d, float(v)) for d, v in L082["series"]["shibor_3m"]["rows"])
    # 逐日现金：严格早于该日的最近一个 Shibor；之前用定期存款利率
    cash_d, j, last = {}, 0, None
    for d in cal[1:]:
        while j < len(shib) and shib[j][0] < d:
            last = shib[j][1]
            j += 1
        rate = last if last is not None else (1.71 if d <= "2006-08-18" else 1.80)
        cash_d[d] = rate / 100 / 252
    mend = {}
    for d in cal:
        mend[d[:7]] = d
    ms_all = sorted(mend)
    hm, cm = {}, {}
    for a, b in zip(ms_all, ms_all[1:]):
        hm[b] = h[mend[b]] / h[mend[a]] - 1
        g = 1.0
        for d in cal:
            if mend[a] < d <= mend[b]:
                g *= 1 + cash_d[d]
        cm[b] = g - 1
    ms = M.months("2005-02", "2026-10")
    one_ = lambda t: 1.0

    def run(rule):
        return engine(ms, rule, cost=0.001, mkt=hm, cash=cm)

    Hh = {t: hm[t] for t in ms}
    out = {"window": [ms[0], ms[-1]], "H": {**M.stats(Hh, ms, cm), **mdd_detail(Hh, ms)}}
    for nm, rule in (("C1", C1Rule(one_)), ("C2", C2Rule(one_))):
        res = run(rule)
        s = {**M.stats(res[0], ms, cm), **mdd_detail(res[0], ms), "avgShare": float(np.mean(res[1]))}
        a = s["avgShare"]
        k = run(lambda i, t, V, a=a: a)
        s["K"] = {**M.stats(k[0], ms, cm), **mdd_detail(k[0], ms)}
        s["triggers"] = spans_cn(ms, res[1])
        out[nm] = s
    return out


def spans_cn(ms, shares):
    out, cur = [], None
    for t, e in zip(ms, shares):
        f = e < 1 - 1e-12
        if f and cur is None:
            cur = [t, t]
        elif f:
            cur[1] = t
        elif cur is not None:
            out.append(cur)
            cur = None
    if cur:
        out.append(cur)
    return out


results["cn"] = cn_block()

(HERE / "results.json").write_text(json.dumps(results, ensure_ascii=False, indent=1) + "\n")

# ---------------------------------------------------------------- 打印摘要
def pct(x):
    return f"{x * 100:.2f}"


for k in ("H", "B", "C1", "C2", "VT3"):
    s = main_stats[k]
    print(k, pct(s["cagr"]), pct(s["mdd"]), f"{s['sharpe']:.3f}", s.get("peak"), s.get("trough"), f"{s.get('avgShare', 1):.3f}")
for c in ("C1", "C2"):
    print(c, gates[c]["verdict"], {g: v["pass"] for g, v in gates[c]["gates"].items()})
    print("  K", pct(comparators[c]["K"]["cagr"]), pct(comparators[c]["K"]["mdd"]), "Bs", pct(comparators[c]["Bs"]["cagr"]), pct(comparators[c]["Bs"]["mdd"]))
    i = incr[c]
    print("  overlap", i["overlapE"], "base", i["baseE"], "delta", i["deltaMdd"], "ov", i["ovDeltaMdd"], "new", i["newDeltaMdd"], "newEvidence", i["newEvidence"], i["reasons"])
