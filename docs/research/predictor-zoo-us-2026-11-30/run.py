#!/usr/bin/env python3
"""L-090 主实现：按 SPEC 计算描述（单变量与组合的样本外 R²）、确认候选 C1 / C2 与门槛、探索网格 → results.json。

预测引擎：递归扩展窗口 OLS，用累加和闭式解（第二实现 replicate.py 用 numpy.linalg.lstsq 逐月重估）。
组合引擎：`strategy-optimize-2026-11-30/modules.run_portfolio`（L-077 统一口径）。
"""
from __future__ import annotations

import json
import math
import sys
import time
from pathlib import Path

import numpy as np

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parents[0] / "strategy-optimize-2026-11-30"))
import common as C  # noqa: E402
import modules as M  # noqa: E402

T0 = time.time()
C.check_sha()
RAW = C.load_raw()
Y = C.target(RAW)
X = C.predictors(RAW)
XGW = C.predictors(RAW, C.LAG_GW)
SHT = C.shtint(RAW)
MKT, RF, TIER = C.load_portfolio()
add, months = C.add_month, C.months


# ---------------------------------------------------------------- 预测引擎
def uni_forecasts(x, y, fit0, t_last):
    """收益月 t（fit0+1 … t_last）的单变量预测与斜率：样本 s ∈ [fit0, t−1] 的 (x[s−1], y[s])。"""
    n = sx = sy = sxx = sxy = 0.0
    f, b_out = {}, {}
    for t in months(add(fit0, 1), t_last):
        s = add(t, -1)
        xv, yv = x[add(s, -1)], y[s]
        n += 1
        sx += xv
        sy += yv
        sxx += xv * xv
        sxy += xv * yv
        den = n * sxx - sx * sx
        b = (n * sxy - sx * sy) / den if n >= 2 and abs(den) > 1e-18 else 0.0
        a = (sy - b * sx) / n
        f[t] = a + b * x[s]
        b_out[t] = b
    return f, b_out


def hist_mean(y, fit0, t_last):
    out, n, s = {}, 0, 0.0
    for t in months(add(fit0, 1), t_last):
        n += 1
        s += y[add(t, -1)]
        out[t] = s / n
    return out


T_LAST = "2026-01"  # 最后一个预测月（用 2025-12 月末读数；y 只到 2025-12，所以 2026-01 只有预测没有实现）
Y_EXT = dict(Y)


def build(Xs, fit0=C.FIT0, vars_=C.ALLVARS):
    HM = hist_mean(Y, fit0, T_LAST)
    U, CT = {}, {}
    for v in vars_:
        f, b = uni_forecasts(Xs[v], Y, fit0, T_LAST)
        U[v] = f
        ct = {}
        for t in f:
            g = HM[t] if b[t] * C.SIGN[v] < 0 else f[t]
            ct[t] = max(g, 0.0)
        CT[v] = ct
    return HM, U, CT


HM, U, CT = build(X)
HM_GW, U_GW, CT_GW = build(XGW)
TS = months(add(C.FIT0, 1), T_LAST)


def pool(D, vars_, how="mean"):
    out = {}
    for t in TS:
        vals = [D[v][t] for v in vars_]
        out[t] = float(np.median(vals)) if how == "median" else sum(vals) / len(vals)
    return out


OVERLAP_FREE = ["de", "svar", "ntis", "ltr", "dfr"]
POOLS = {
    "POOL": pool(CT, C.ALLVARS),
    "MEAN_U": pool(U, C.ALLVARS),
    "MEDIAN_CT": pool(CT, C.ALLVARS, "median"),
    "MACRO_CT": pool(CT, C.MACRO),
    "TECH_CT": pool(CT, C.TECH),
    "NOOVERLAP_CT": pool(CT, OVERLAP_FREE),
    "GW_CT": pool(CT_GW, C.ALLVARS),
}


def kitchen_sink():
    out = {}
    rows = [s for s in months(C.FIT0, "2025-12")]
    Xm = np.array([[X[v][add(s, -1)] for v in C.MACRO] for s in rows])
    yv = np.array([Y[s] for s in rows])
    for t in months(C.OOS0, T_LAST):
        k = rows.index(add(t, -1)) + 1
        A = np.column_stack([np.ones(k), Xm[:k]])
        beta = np.linalg.lstsq(A, yv[:k], rcond=None)[0]
        xt = np.array([1.0] + [X[v][add(t, -1)] for v in C.MACRO])
        out[t] = float(xt @ beta)
    return out


POOLS["KITCHEN"] = kitchen_sink()
D = {t: POOLS["POOL"][t] - HM[t] for t in TS}


# ---------------------------------------------------------------- 样本外 R²
def r2os(f, hm, a, b, y=Y):
    ms = [t for t in months(a, b) if t in y and t in f]
    e1 = np.array([y[t] - f[t] for t in ms])
    e0 = np.array([y[t] - hm[t] for t in ms])
    r2 = 1 - float((e1 ** 2).sum() / (e0 ** 2).sum())
    adj = e0 ** 2 - (e1 ** 2 - np.array([(hm[t] - f[t]) ** 2 for t in ms]))
    sd = float(adj.std(ddof=1))
    if sd < 1e-15:  # 预测与历史平均处处相同（CT 限制下斜率一直是错的符号）
        return {"r2": r2, "cw_t": None, "cw_p": None, "n": len(ms)}
    cw_t = float(adj.mean() / (sd / math.sqrt(len(adj))))
    p = 0.5 * math.erfc(cw_t / math.sqrt(2))
    return {"r2": r2, "cw_t": cw_t, "cw_p": p, "n": len(ms)}


def r2_table(f, hm):
    return {k: r2os(f, hm, a, b) for k, (a, b) in C.PERIODS.items()}


desc_vars = {v: {"u": r2_table(U[v], HM), "ct": r2_table(CT[v], HM)} for v in C.ALLVARS}
desc_pools = {k: r2_table(p, HM) for k, p in POOLS.items()}

# shtint（含前视）：FIT 起点 1973-02，预测 1975-01 起
hm_s = hist_mean(Y, "1973-02", "2025-12")
f_s, _ = uni_forecasts(SHT, Y, "1973-02", "2025-12")
desc_shtint = {k: r2os(f_s, hm_s, max(a, "1975-01"), b) for k, (a, b) in C.PERIODS.items() if b >= "1975-01"}

# forecastdom 核对：GW 原口径，FIT 1927-01，样本外 1947-01 至 2010-12，无限制
hm_fd = hist_mean(Y, "1927-01", "2010-12")
check_fd = {}
for v, pub in (("dp", 0.129), ("ep", -1.452), ("ntis", -0.761), ("tbl", -0.043), ("infl", -0.086)):
    f_fd, _ = uni_forecasts(XGW[v], Y, "1927-01", "2010-12")
    check_fd[v] = {"mine": r2os(f_fd, hm_fd, "1947-01", "2010-12")["r2"] * 100, "forecastdom": pub}

# D 的描述
def share_pos(a, b):
    ms = months(a, b)
    return sum(D[t] > 0 for t in ms) / len(ms)


d_share = {k: share_pos(a, b) for k, (a, b) in C.PERIODS.items()}
MAIN_MS = months(*C.MAIN)
cross = {}
for t in MAIN_MS:
    k = (TIER[add(t, -1)], "pos" if D[t] > 0 else "neg")
    cross[f"{k[0]}|{k[1]}"] = cross.get(f"{k[0]}|{k[1]}", 0) + 1
runs, cur, longest = 0, None, (0, None, None)
start, length = None, 0
for t in MAIN_MS:
    s = D[t] > 0
    if s != cur:
        runs += 1
        cur, start, length = s, t, 1
    else:
        length += 1
    if length > longest[0]:
        longest = (length, start, t, "pos" if s else "neg")
d_runs = {"runs": runs, "longest": {"months": longest[0], "from": longest[1], "to": longest[2], "sign": longest[3]},
          "mainSharePos": sum(D[t] > 0 for t in MAIN_MS) / len(MAIN_MS)}


# ---------------------------------------------------------------- 组合
SLEEVES = {"MKT": MKT, "CASH": RF}


def w(t, lag=1):
    return C.SHARE[TIER[add(t, -lag)]]


def tier_shift(t, k, lag=1):
    return C.SHARE[C.shift_tier(TIER[add(t, -lag)], k)]


def run(efn, ms, cost=0.0005):
    return M.run_portfolio(ms, lambda t: {"MKT": efn(t), "CASH": 1 - efn(t)}, SLEEVES, cost=cost)


def mdd_detail(rs, ms):
    v, pk, pkm, dd, out = 1.0, 1.0, None, 0.0, (None, None)
    for t in ms:
        v *= 1 + rs[t]
        if v > pk:
            pk, pkm = v, t
        if v / pk - 1 < dd:
            dd, out = v / pk - 1, (pkm, t)
    return out


def stat(rs, ms, efn=None):
    s = M.stats(rs, ms, RF)
    pk, tr = mdd_detail(rs, ms)
    s.update({"ddPeak": pk, "ddTrough": tr})
    if efn is not None:
        s["avgEquity"] = float(np.mean([efn(t) for t in ms]))
    return s


def evaluate(efn, ms, cost=0.0005):
    return stat(run(efn, ms, cost), ms, efn)


def hold(ms):
    return stat({t: MKT[t] for t in ms}, ms, lambda t: 1.0)


def e_B(t, lag=1):
    return w(t, lag)


def e_C1(t, dl=0, lag=1, sig=None):
    d = (sig or D)[add(t, -dl)]
    return tier_shift(t, -1, lag) if d < 0 else w(t, lag)


def e_C2(t, dl=0, lag=1, sig=None):
    d = (sig or D)[add(t, -dl)]
    return tier_shift(t, 1, lag) if d > 0 else w(t, lag)


H1 = months(C.MAIN[0], "1999-07")
H2 = months("1999-08", C.MAIN[1])
R6 = months("2015-01", C.MAIN[1])
SUB = {"main": MAIN_MS, "h1": H1, "h2": H2, "since2015": R6, "since2020": months("2020-01", C.MAIN[1]),
       "since2023": months("2023-01", C.MAIN[1]), "since2010pub": months("2010-03", C.MAIN[1]),
       "pre2015": months(C.MAIN[0], "2014-12")}
if len(H1) != 318 or len(H2) != 318 or len(MAIN_MS) != 636:
    C.stop("窗口长度不符")


def all_windows(efn, holdx=False):
    return {k: (hold(ms) if holdx else evaluate(efn, ms)) for k, ms in SUB.items()}


main = {"B": all_windows(e_B), "H": all_windows(None, True), "C1": all_windows(e_C1), "C2": all_windows(e_C2)}
for c in ("C1", "C2"):
    avg = main[c]["main"]["avgEquity"]
    main[f"CONST_{c}"] = {k: evaluate(lambda t, a=avg: a, ms) for k, ms in SUB.items()}
k1 = main["C1"]["main"]["avgEquity"] / main["B"]["main"]["avgEquity"]
main["K1"] = {k: evaluate(lambda t: k1 * w(t), ms) for k, ms in SUB.items()}


# ---------------------------------------------------------------- 危机段
H_SERIES = {t: MKT[t] for t in MAIN_MS}
SEGS = C.crisis_segments(H_SERIES, MAIN_MS)


def seg_returns(rs):
    V, val = {None: 1.0}, 1.0
    for t in MAIN_MS:
        val *= 1 + rs[t]
        V[t] = val
    return [V[q] / V[p] - 1 for p, q in SEGS]


def CL(rs):
    return sum(seg_returns(rs))


RS = {"B": run(e_B, MAIN_MS), "C1": run(e_C1, MAIN_MS), "C2": run(e_C2, MAIN_MS)}
crisis = [{"peak": p, "trough": q, "H": hv, "B": bv, "C1": c1v, "C2": c2v}
          for (p, q), hv, bv, c1v, c2v in zip(SEGS, seg_returns(H_SERIES), seg_returns(RS["B"]), seg_returns(RS["C1"]), seg_returns(RS["C2"]))]


# ---------------------------------------------------------------- 门槛
def gates():
    B, C1m, C2m = main["B"], main["C1"], main["C2"]
    out = {}
    # 共用：R2（信号晚一期），R5（成本翻倍），R3（平移）
    late = {c: evaluate(lambda t, f=f: f(t, dl=1), MAIN_MS) for c, f in (("C1", e_C1), ("C2", e_C2))}
    LB = MAIN_MS[1:]  # 档位晚一个月需要 1972-12 的档位（没有），只报告的版本从 1973-03 起
    late_both = {"window": [LB[0], LB[-1]], "B": evaluate(lambda t: e_B(t, 2), LB),
                 "C1": evaluate(lambda t: e_C1(t, dl=1, lag=2), LB),
                 "C2": evaluate(lambda t: e_C2(t, dl=1, lag=2), LB)}
    cost2 = {c: evaluate(f, MAIN_MS, 0.001) for c, f in (("B", e_B), ("C1", e_C1), ("C2", e_C2))}

    N = len(MAIN_MS)
    I1 = [1 if D[t] < 0 else 0 for t in MAIN_MS]
    I2 = [1 if D[t] > 0 else 0 for t in MAIN_MS]
    pos = {t: i for i, t in enumerate(MAIN_MS)}

    def shifted(I, tau):
        return [I[(i - tau) % N] for i in range(N)]

    def e_ind(I, k):
        return lambda t: tier_shift(t, k) if I[pos[t]] else w(t)

    cl_act = CL(RS["C1"])
    cg_act = main["C2"]["main"]["cagr"]
    cl_s, cg_s = [], []
    for tau in range(12, N - 11):
        cl_s.append(CL(run(e_ind(shifted(I1, tau), -1), MAIN_MS)))
        r2s = run(e_ind(shifted(I2, tau), 1), MAIN_MS)
        cg_s.append(M.cagr([r2s[t] for t in MAIN_MS]))
    nS = len(cl_s)
    p1 = (1 + sum(x >= cl_act - 1e-15 for x in cl_s)) / (1 + nS)
    p2 = (1 + sum(x >= cg_act - 1e-15 for x in cg_s)) / (1 + nS)
    ps = sorted([("C1", p1), ("C2", p2)], key=lambda z: z[1])
    holm = {ps[0][0]: min(1.0, ps[0][1] * 2)}
    holm[ps[1][0]] = min(1.0, max(holm[ps[0][0]], ps[1][1]))
    placebo = {"shifts": nS, "C1": {"stat": "CL", "actual": cl_act, "median": float(np.median(cl_s)), "p": p1, "holm": holm["C1"],
                                     "rank": 1 + sum(x > cl_act for x in cl_s)},
               "C2": {"stat": "cagr", "actual": cg_act, "median": float(np.median(cg_s)), "p": p2, "holm": holm["C2"],
                      "rank": 1 + sum(x > cg_act for x in cg_s)}}

    # R4
    contrib = [c1 - b for c1, b in zip(seg_returns(RS["C1"]), seg_returns(RS["B"]))]
    kbest = int(np.argmax(contrib))
    p_, q_ = SEGS[kbest]
    drop = set(months(add(p_, 1) if p_ else MAIN_MS[0], q_))
    keep = [t for t in MAIN_MS if t not in drop]
    r4_c1 = {"segment": [p_, q_], "contrib": contrib[kbest],
             "mddC": M.mdd([RS["C1"][t] for t in keep]), "mddB": M.mdd([RS["B"][t] for t in keep])}
    years = sorted({t[:4] for t in MAIN_MS})
    ydiff = {}
    for yv in years:
        ms = [t for t in MAIN_MS if t[:4] == yv]
        ydiff[yv] = math.log(1 + M.cum([RS["C2"][t] for t in ms])) - math.log(1 + M.cum([RS["B"][t] for t in ms]))
    ybest = max(ydiff, key=ydiff.get)
    keep2 = [t for t in MAIN_MS if t[:4] != ybest]
    r4_c2 = {"year": ybest, "logDiff": ydiff[ybest], "cagrC": M.cagr([RS["C2"][t] for t in keep2]),
             "cagrB": M.cagr([RS["B"][t] for t in keep2])}

    def row(id_, label, ok, text, **kw):
        return {"id": id_, "label": label, "pass": bool(ok), "text": text, **kw}

    pp = lambda v: f"{v * 100:+.2f}"  # noqa: E731
    pc = lambda v: f"{v * 100:.2f}%"  # noqa: E731

    # C1 防守型
    b, c = B["main"], C1m["main"]
    cst = main["CONST_C1"]["main"]
    r1 = [(C1m[h]["mdd"] - B[h]["mdd"], C1m[h]["cagr"] - B[h]["cagr"]) for h in ("h1", "h2")]
    r6 = (C1m["since2015"]["mdd"] - B["since2015"]["mdd"], C1m["since2015"]["cagr"] - B["since2015"]["cagr"])
    rows1 = [
        row("D1", "D1 回撤浅 ≥ 3 个百分点", c["mdd"] - b["mdd"] >= 0.03, f"回撤 {pc(c['mdd'])} 对现行 {pc(b['mdd'])}，差 {pp(c['mdd'] - b['mdd'])}"),
        row("D2", "D2 年化不低于现行 − 0.5", c["cagr"] >= b["cagr"] - 0.005, f"年化 {pc(c['cagr'])} 对 {pc(b['cagr'])}，差 {pp(c['cagr'] - b['cagr'])}"),
        row("D3", "D3 胜过同平均仓位恒定持有", c["cagr"] > cst["cagr"], f"恒定 {c['avgEquity'] * 100:.1f}% 股票年化 {pc(cst['cagr'])}"),
        row("R1", "R1 两半", all(dm > 0 and dc >= -0.01 for dm, dc in r1),
            f"前半回撤差 {pp(r1[0][0])}、年化差 {pp(r1[0][1])}；后半 {pp(r1[1][0])}、{pp(r1[1][1])}"),
        row("R2", "R2 信号晚一个月", late["C1"]["mdd"] - b["mdd"] >= 0.03 and late["C1"]["cagr"] >= b["cagr"] - 0.005,
            f"回撤差 {pp(late['C1']['mdd'] - b['mdd'])}、年化差 {pp(late['C1']['cagr'] - b['cagr'])}"),
        row("R3", "R3 时点安慰剂（Holm ≤ 0.10）", placebo["C1"]["holm"] <= 0.10,
            f"危机段合并损失 p {placebo['C1']['p']:.3f}，Holm {placebo['C1']['holm']:.3f}"),
        row("R4", "R4 去掉防守最好一段", r4_c1["mddC"] - r4_c1["mddB"] > 0,
            f"去掉 {p_ or '起点'}→{q_} 后回撤差 {pp(r4_c1['mddC'] - r4_c1['mddB'])}"),
        row("R5", "R5 成本翻倍", cost2["C1"]["mdd"] - cost2["B"]["mdd"] >= 0.03 and cost2["C1"]["cagr"] >= cost2["B"]["cagr"] - 0.005,
            f"回撤差 {pp(cost2['C1']['mdd'] - cost2['B']['mdd'])}、年化差 {pp(cost2['C1']['cagr'] - cost2['B']['cagr'])}"),
        row("R6", "R6 2015 年起仍有效", r6[0] > 0 and r6[1] >= -0.01, f"回撤差 {pp(r6[0])}、年化差 {pp(r6[1])}"),
    ]
    # C2 进攻型
    c = C2m["main"]
    r1b = [(C2m[h]["cagr"] - B[h]["cagr"], C2m[h]["mdd"] - B[h]["mdd"]) for h in ("h1", "h2")]
    r6b = (C2m["since2015"]["cagr"] - B["since2015"]["cagr"], C2m["since2015"]["mdd"] - B["since2015"]["mdd"])
    rows2 = [
        row("O1", "O1 年化 ≥ 现行 + 1", c["cagr"] >= b["cagr"] + 0.01, f"年化 {pc(c['cagr'])} 对 {pc(b['cagr'])}，差 {pp(c['cagr'] - b['cagr'])}"),
        row("O2", "O2 回撤不深超过 3", c["mdd"] >= b["mdd"] - 0.03, f"回撤 {pc(c['mdd'])} 对 {pc(b['mdd'])}，差 {pp(c['mdd'] - b['mdd'])}"),
        row("O3", "O3 夏普不低于现行", c["sharpe"] >= b["sharpe"], f"夏普 {c['sharpe']:.3f} 对 {b['sharpe']:.3f}"),
        row("R1", "R1 两半", all(dc > 0 and dm >= -0.06 for dc, dm in r1b),
            f"前半年化差 {pp(r1b[0][0])}、回撤差 {pp(r1b[0][1])}；后半 {pp(r1b[1][0])}、{pp(r1b[1][1])}"),
        row("R2", "R2 信号晚一个月", late["C2"]["cagr"] >= b["cagr"] + 0.01 and late["C2"]["mdd"] >= b["mdd"] - 0.03,
            f"年化差 {pp(late['C2']['cagr'] - b['cagr'])}、回撤差 {pp(late['C2']['mdd'] - b['mdd'])}"),
        row("R3", "R3 时点安慰剂（Holm ≤ 0.10）", placebo["C2"]["holm"] <= 0.10,
            f"年化 p {placebo['C2']['p']:.3f}，Holm {placebo['C2']['holm']:.3f}"),
        row("R4", "R4 去掉最好一年", r4_c2["cagrC"] - r4_c2["cagrB"] > 0, f"去掉 {ybest} 年后年化差 {pp(r4_c2['cagrC'] - r4_c2['cagrB'])}"),
        row("R5", "R5 成本翻倍", cost2["C2"]["cagr"] >= cost2["B"]["cagr"] + 0.01 and cost2["C2"]["mdd"] >= cost2["B"]["mdd"] - 0.03,
            f"年化差 {pp(cost2['C2']['cagr'] - cost2['B']['cagr'])}、回撤差 {pp(cost2['C2']['mdd'] - cost2['B']['mdd'])}"),
        row("R6", "R6 2015 年起仍有效", r6b[0] > 0 and r6b[1] >= -0.06, f"年化差 {pp(r6b[0])}、回撤差 {pp(r6b[1])}"),
    ]

    def verdict(rows, main_ids):
        mains = all(r["pass"] for r in rows if r["id"] in main_ids)
        rob = all(r["pass"] for r in rows if r["id"] not in main_ids)
        return "历史未证伪" if mains and rob else ("部分成立（历史）" if mains else "不通过")

    out["C1"] = {"type": "防守型", "rows": rows1, "verdict": verdict(rows1, {"D1", "D2", "D3"}),
                 "failed": [r["id"] for r in rows1 if not r["pass"]]}
    out["C2"] = {"type": "进攻型", "rows": rows2, "verdict": verdict(rows2, {"O1", "O2", "O3"}),
                 "failed": [r["id"] for r in rows2 if not r["pass"]]}
    return out, {"late": late, "lateBoth": late_both, "cost2": cost2, "placebo": placebo, "r4C1": r4_c1, "r4C2": r4_c2}


GATES, GDETAIL = gates()


# ---------------------------------------------------------------- 探索
def sig_from(p):
    return {t: p[t] - HM[t] for t in TS}


def sig_gw():
    return {t: POOLS["GW_CT"][t] - HM_GW[t] for t in TS}


VAR60 = {}
for t in months("1950-01", T_LAST):
    VAR60[t] = float(np.var([Y[add(t, -k)] for k in range(1, 61)], ddof=1))
DQ = {}
hist = []
for t in months(C.OOS0, T_LAST):
    hist.append(D[t])
    DQ[t] = float(np.quantile(hist, 0.8)) if len(hist) >= 120 else None


def mv(f, t):
    return min(1.0, max(0.0, f / (3 * VAR60[t])))


EXPLORE_DEF = [
    ("X1", "对称：偏低降一档、偏高升一档", lambda t: tier_shift(t, -1) if D[t] < 0 else (tier_shift(t, 1) if D[t] > 0 else w(t))),
    ("X2", "原提议：组合预期超额为负才降一档（不加限制的平均）", lambda t: tier_shift(t, -1) if POOLS["MEAN_U"][t] < 0 else w(t)),
    ("X3", "原提议：偏高到历史前 20% 时补满", lambda t: 1.0 if DQ[t] is not None and D[t] >= DQ[t] and POOLS["POOL"][t] > 0 else w(t)),
    ("X4a", "无限制均值池（RSZ）· 偏低降一档", lambda t, s=sig_from(POOLS["MEAN_U"]): e_C1(t, sig=s)),
    ("X4b", "无限制均值池（RSZ）· 偏高升一档", lambda t, s=sig_from(POOLS["MEAN_U"]): e_C2(t, sig=s)),
    ("X5a", "中位数池 · 偏低降一档", lambda t, s=sig_from(POOLS["MEDIAN_CT"]): e_C1(t, sig=s)),
    ("X5b", "中位数池 · 偏高升一档", lambda t, s=sig_from(POOLS["MEDIAN_CT"]): e_C2(t, sig=s)),
    ("X6a", "只用 14 个宏观变量 · 偏低降一档", lambda t, s=sig_from(POOLS["MACRO_CT"]): e_C1(t, sig=s)),
    ("X6b", "只用 14 个宏观变量 · 偏高升一档", lambda t, s=sig_from(POOLS["MACRO_CT"]): e_C2(t, sig=s)),
    ("X7a", "只用 8 个技术信号 · 偏低降一档", lambda t, s=sig_from(POOLS["TECH_CT"]): e_C1(t, sig=s)),
    ("X7b", "只用 8 个技术信号 · 偏高升一档", lambda t, s=sig_from(POOLS["TECH_CT"]): e_C2(t, sig=s)),
    ("X8", "均值-方差单独择时（替代现行）", lambda t: mv(POOLS["POOL"][t], t)),
    ("X9", "均值-方差补位：取现行与均值-方差的较高者", lambda t: max(w(t), mv(POOLS["POOL"][t], t))),
    ("X10", "均值-方差封顶：取较低者", lambda t: min(w(t), mv(POOLS["POOL"][t], t))),
    ("X11", "X8 的波动对照：用历史平均代替组合预测", lambda t: mv(HM[t], t)),
    ("X12a", "GW 原口径（盈利不滞后）· 偏低降一档", lambda t, s=sig_gw(): e_C1(t, sig=s)),
    ("X12b", "GW 原口径（盈利不滞后）· 偏高升一档", lambda t, s=sig_gw(): e_C2(t, sig=s)),
    ("X13a", "去掉与旧研究重叠的变量（剩 5 个）· 偏低降一档", lambda t, s=sig_from(POOLS["NOOVERLAP_CT"]): e_C1(t, sig=s)),
    ("X13b", "去掉与旧研究重叠的变量（剩 5 个）· 偏高升一档", lambda t, s=sig_from(POOLS["NOOVERLAP_CT"]): e_C2(t, sig=s)),
]
B_ = main["B"]
H_ = main["H"]["main"]
explore = []
for id_, label, f in EXPLORE_DEF:
    m_ = evaluate(f, MAIN_MS)
    h1, h2, r6 = evaluate(f, H1), evaluate(f, H2), evaluate(f, R6)
    explore.append({"id": id_, "label": label, "cagr": m_["cagr"], "mdd": m_["mdd"], "sharpe": m_["sharpe"], "avgEquity": m_["avgEquity"],
                    "dB": m_["cagr"] - B_["main"]["cagr"], "dH": m_["cagr"] - H_["cagr"], "dMdd": m_["mdd"] - B_["main"]["mdd"],
                    "h1dB": h1["cagr"] - B_["h1"]["cagr"], "h2dB": h2["cagr"] - B_["h2"]["cagr"],
                    "h1dMdd": h1["mdd"] - B_["h1"]["mdd"], "h2dMdd": h2["mdd"] - B_["h2"]["mdd"],
                    "r6dB": r6["cagr"] - B_["since2015"]["cagr"], "r6dMdd": r6["mdd"] - B_["since2015"]["mdd"]})

# ---------------------------------------------------------------- 输出
res = {
    "study": "L-090", "date": "2026-11-30",
    "data": {"gwVersion": "Goyal 主页 GW (2008) 更新版月度，截至 2025-12（2026-11-30 下载）", "csvSha": C.SHA["csv"],
             "fit0": C.FIT0, "oos": [C.OOS0, C.OOS1], "main": list(C.MAIN), "periods": C.PERIODS},
    "describe": {"vars": desc_vars, "pools": desc_pools, "shtint": desc_shtint, "forecastdomCheck": check_fd,
                 "dSharePos": d_share, "dRuns": d_runs, "tierCross": cross},
    "main": main, "crisis": crisis, "gates": GATES, "gateDetail": GDETAIL, "explore": explore,
    "dLatest": {t: D[t] for t in months("2025-01", T_LAST)},
    "poolLatest": {t: {"POOL": POOLS["POOL"][t], "HM": HM[t]} for t in months("2025-07", T_LAST)},
    "seconds": round(time.time() - T0, 1),
}
(HERE / "results.json").write_text(json.dumps(res, ensure_ascii=False, indent=1) + "\n")
print(json.dumps({"C1": GATES["C1"]["verdict"], "C1failed": GATES["C1"]["failed"], "C2": GATES["C2"]["verdict"], "C2failed": GATES["C2"]["failed"],
                  "B": [round(main["B"]["main"][k], 4) for k in ("cagr", "mdd", "sharpe")],
                  "C1": [round(main["C1"]["main"][k], 4) for k in ("cagr", "mdd", "sharpe")],
                  "C2": [round(main["C2"]["main"][k], 4) for k in ("cagr", "mdd", "sharpe")],
                  "H": [round(main["H"]["main"][k], 4) for k in ("cagr", "mdd", "sharpe")],
                  "poolR2": {k: round(v["r2"] * 100, 3) for k, v in desc_pools["POOL"].items()},
                  "fd": check_fd, "sec": res["seconds"]}, ensure_ascii=False))
