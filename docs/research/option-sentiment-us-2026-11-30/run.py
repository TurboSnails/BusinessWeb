#!/usr/bin/env python3
"""L-080 主实现：按 SPEC.md（冻结提交 46465686）计算 C1、C2 的门槛、报告项与探索网格。

用法：research-py/.venv/bin/python -I docs/research/option-sentiment-us-2026-11-30/run.py
输出：同目录 results.json（只含汇总统计，不含月度序列——X15 用到 AQR 管理期货）。
"""
import json
import math
import sys
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
R = HERE.parents[0]
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(R / "strategy-optimize-r2-2026-11-30"))
import numpy as np  # noqa: E402

import r2common as R2  # noqa: E402
import signals as SG  # noqa: E402

M = R2.M
D, XX = R2.load()
X = SG.build()
MKT, RF = D.MKT, D.RF
SL = {"MKT": MKT, "CASH": RF, "MF": D.sleeves["MF"]}
add = M.add_month
MAIN = M.months("1990-02", "2026-09")
H1, H2 = M.months("1990-02", "2008-05"), M.months("2008-06", "2026-09")
PRE10, POST10 = M.months("1990-02", "2009-12"), M.months("2010-01", "2026-09")
SIGM = M.months("1990-01", "2026-08")
COST = 0.0005
assert len(MAIN) == 440 and len(H1) == 220 and len(SIGM) == 440


# ---------------------------------------------------------------- 工具
def w(t, lag=1):
    return D.w(t, lag)


def refill_set(hi, lo=1, hk=3):
    return {add(s, k) for s, v in hi.items() if v for k in range(lo, hk + 1)}


def run(efn, ms, cost=COST, mf=None):
    def tgt(t):
        e = efn(t)
        out = {"MKT": e}
        x = mf(t, e) if mf else 0.0
        if x:
            out["MF"] = x
        out["CASH"] = 1 - e - x
        return out
    return M.run_portfolio(ms, tgt, SL, cost)


def st(series, ms):
    rs = [series[t] for t in ms]
    s = M.stats(series, ms, RF)
    wv, pk, pkm, dd, ddp, ddt = 1.0, 1.0, add(ms[0], -1), 0.0, None, None
    for t, r in zip(ms, rs):
        wv *= 1 + r
        if wv > pk:
            pk, pkm = wv, t
        if wv / pk - 1 < dd:
            dd, ddp, ddt = wv / pk - 1, pkm, t
    s.update({"ddPeak": ddp, "ddTrough": ddt})
    return s


def cagr(series, ms):
    return M.cagr([series[t] for t in ms])


def mdd(series, ms):
    return M.mdd([series[t] for t in ms])


def avg_e(efn, ms):
    return float(np.mean([efn(t) for t in ms]))


# ---------------------------------------------------------------- 候选
HI, NEG = X["HI"], X["NEG"]


def make_c1(hi, lag=0):
    rs = refill_set(hi, 1 + lag, 3 + lag)
    return lambda t: 1.0 if t in rs else w(t)


def make_c2(hi, neg, lag=0):
    rs = refill_set(hi, 1 + lag, 3 + lag)

    def f(t):
        if neg.get(add(t, -1 - lag), False):
            return min(w(t), 0.5)
        return 1.0 if t in rs else w(t)
    return f


eB = lambda t: w(t)  # noqa: E731
eH = lambda t: 1.0  # noqa: E731
CAND = {"C1": make_c1(HI), "C2": make_c2(HI, NEG)}


def series_for(name, ms=MAIN, cost=COST):
    return run(CAND[name], ms, cost)


B = run(eB, MAIN)
H = {t: MKT[t] for t in MAIN}
res = {"study": "L-080", "spec": "SPEC.md（冻结提交 46465686）", "window": {"start": MAIN[0], "end": MAIN[-1], "n": len(MAIN)},
       "halves": [[H1[0], H1[-1]], [H2[0], H2[-1]]], "main": {}, "gates": {}, "report": {}, "explore": []}

ser = {"B": B, "H": H}
for c in CAND:
    ser[c] = run(CAND[c], MAIN)
for k in ["C1", "C2", "B", "H"]:
    s = st(ser[k], MAIN)
    efn = CAND.get(k, eB if k == "B" else eH)
    # SPEC 第 1 节：每个窗口单独从首月模拟（首月换手记 0）
    sub = {nm: (H if k == "H" else run(efn, ms_)) for nm, ms_ in (("pre", PRE10), ("post", POST10), ("h1", H1), ("h2", H2))}
    s.update({"avgEquity": avg_e(efn, MAIN), "pre2010": cagr(sub["pre"], PRE10), "post2010": cagr(sub["post"], POST10),
              "post2010mdd": mdd(sub["post"], POST10), "h1": cagr(sub["h1"], H1), "h2": cagr(sub["h2"], H2),
              "h1mdd": mdd(sub["h1"], H1), "h2mdd": mdd(sub["h2"], H2)})
    res["main"][k] = s
for c in CAND:
    a = res["main"][c]["avgEquity"]
    cs = run(lambda t, a=a: a, MAIN)
    res["main"][f"CONST_{c}"] = {**st(cs, MAIN), "avgEquity": a}

# ---------------------------------------------------------------- 门槛
sB = res["main"]["B"]


def gates(c):
    s = res["main"][c]
    rows = []
    o1 = s["cagr"] - sB["cagr"]
    rows.append({"id": "O1", "label": "年化比现行多 ≥ 1 个百分点", "pass": o1 >= 0.010 - 1e-12,
                 "value": o1, "text": f"{s['cagr']*100:.2f}% 对 {sB['cagr']*100:.2f}%，多 {o1*100:+.2f}"})
    o2 = s["mdd"] - sB["mdd"]
    rows.append({"id": "O2", "label": "最大回撤不比现行深超过 3 个百分点", "pass": o2 >= -0.03,
                 "value": o2, "text": f"{s['mdd']*100:.2f}% 对 {sB['mdd']*100:.2f}%（差 {o2*100:+.2f}）"})
    rows.append({"id": "O3", "label": "夏普不低于现行", "pass": s["sharpe"] >= sB["sharpe"],
                 "value": s["sharpe"] - sB["sharpe"], "text": f"{s['sharpe']:.3f} 对 {sB['sharpe']:.3f}"})
    # R1
    hs = []
    for nm, ms in (("H1", H1), ("H2", H2)):
        cs, bs = series_for(c, ms), run(eB, ms)
        hs.append({"half": nm, "dCagr": cagr(cs, ms) - cagr(bs, ms), "dMdd": mdd(cs, ms) - mdd(bs, ms),
                   "cagr": cagr(cs, ms), "bCagr": cagr(bs, ms), "mdd": mdd(cs, ms), "bMdd": mdd(bs, ms)})
    r1 = all(h["dCagr"] > 0 and h["dMdd"] >= -0.06 for h in hs)
    rows.append({"id": "R1", "label": "前后两半都更好（回撤在 6 个百分点内）", "pass": r1, "halves": hs,
                 "text": "；".join(f"{'前半' if h['half']=='H1' else '后半'}年化 {h['dCagr']*100:+.2f}、回撤 {h['dMdd']*100:+.2f}" for h in hs)})
    # R2 晚一个月（只延后期权信号）
    lagf = make_c1(HI, 1) if c == "C1" else make_c2(HI, NEG, 1)
    ls = run(lagf, MAIN)
    d1, d2 = cagr(ls, MAIN) - sB["cagr"], mdd(ls, MAIN) - sB["mdd"]
    # 报告：档位也晚一个月
    rs_both = refill_set(HI, 2, 4)
    if c == "C1":
        f2 = lambda t: 1.0 if t in rs_both else w(t, 2)  # noqa: E731
    else:
        f2 = lambda t: (min(w(t, 2), 0.5) if NEG.get(add(t, -2), False) else (1.0 if t in rs_both else w(t, 2)))  # noqa: E731
    lb, bb = run(f2, MAIN), run(lambda t: w(t, 2), MAIN)
    rows.append({"id": "R2", "label": "信号晚一个月仍满足 O1、O2", "pass": d1 >= 0.010 - 1e-12 and d2 >= -0.03,
                 "dCagr": d1, "dMdd": d2, "cagr": cagr(ls, MAIN), "mdd": mdd(ls, MAIN),
                 "bothLag": {"cagr": cagr(lb, MAIN), "mdd": mdd(lb, MAIN), "bCagr": cagr(bb, MAIN), "bMdd": mdd(bb, MAIN)},
                 "text": f"{cagr(ls, MAIN)*100:.2f}%（多 {d1*100:+.2f}），回撤 {mdd(ls, MAIN)*100:.2f}%（差 {d2*100:+.2f}）"})
    # R4 去掉最好一年
    cs = ser[c]
    years = sorted({t[:4] for t in MAIN})
    yd = {}
    for y in years:
        ym = [t for t in MAIN if t[:4] == y]
        yd[y] = math.log(1 + M.cum([cs[t] for t in ym])) - math.log(1 + M.cum([B[t] for t in ym]))
    by = max(yd, key=yd.get)
    rest = [t for t in MAIN if t[:4] != by]
    d4 = cagr(cs, rest) - cagr(B, rest)
    rows.append({"id": "R4", "label": "去掉增量最大的一年仍多于现行", "pass": d4 > 0, "year": by, "yearLogDiff": yd[by], "dCagr": d4,
                 "text": f"去掉 {by} 年（该年多 {yd[by]*100:.1f} 个对数百分点）后多 {d4*100:+.2f}"})
    # R5 成本翻倍
    c5, b5 = series_for(c, MAIN, 0.001), run(eB, MAIN, 0.001)
    e1, e2 = cagr(c5, MAIN) - cagr(b5, MAIN), mdd(c5, MAIN) - mdd(b5, MAIN)
    rows.append({"id": "R5", "label": "成本翻倍仍满足 O1、O2", "pass": e1 >= 0.010 - 1e-12 and e2 >= -0.03, "dCagr": e1, "dMdd": e2,
                 "cagr": cagr(c5, MAIN), "bCagr": cagr(b5, MAIN),
                 "text": f"多 {e1*100:+.2f}，回撤差 {e2*100:+.2f}"})
    return rows


for c in CAND:
    res["gates"][c] = {"rows": gates(c)}

# R3 安慰剂（循环平移）
hi_arr = [HI.get(m, False) for m in SIGM]
neg_arr = [NEG.get(m, False) for m in SIGM]
TAUS = list(range(12, 429))
assert len(TAUS) == 417
pl = {"C1": [], "C2": []}
for tau in TAUS:
    hs = {SIGM[i]: hi_arr[(i - tau) % 440] for i in range(440)}
    ns = {SIGM[i]: neg_arr[(i - tau) % 440] for i in range(440)}
    pl["C1"].append(cagr(run(make_c1(hs), MAIN), MAIN))
    pl["C2"].append(cagr(run(make_c2(hs, ns), MAIN), MAIN))
raw_p = {c: (1 + sum(v >= res["main"][c]["cagr"] - 1e-15 for v in pl[c])) / (1 + len(TAUS)) for c in CAND}
order = sorted(CAND, key=lambda c: raw_p[c])
adj = {}
adj[order[0]] = min(1.0, raw_p[order[0]] * 2)
adj[order[1]] = min(1.0, max(adj[order[0]], raw_p[order[1]]))
for c in CAND:
    row = {"id": "R3", "label": "信号循环平移安慰剂（Holm ≤ 0.10）", "pass": adj[c] <= 0.10, "p": raw_p[c], "pHolm": adj[c],
           "placeboMedian": float(np.median(pl[c])), "placeboP90": float(np.quantile(pl[c], 0.9)),
           "text": f"原始 p {raw_p[c]:.3f}，Holm {adj[c]:.3f}；平移年化中位 {np.median(pl[c])*100:.2f}%"}
    rows = res["gates"][c]["rows"]
    rows.insert(5, row)  # O1 O2 O3 R1 R2 R3 R4 R5


def verdict(rows):
    o = all(r["pass"] for r in rows if r["id"].startswith("O"))
    rr = all(r["pass"] for r in rows if r["id"].startswith("R"))
    if o and rr:
        return "历史未证伪"
    if o:
        return "部分成立（历史）"
    return "不通过"


for c in CAND:
    g = res["gates"][c]
    g["verdict"] = verdict(g["rows"])
    g["failed"] = [r["id"] for r in g["rows"] if not r["pass"]]

# ---------------------------------------------------------------- 报告项
rep = res["report"]
# 补满段
rs_c1 = sorted(refill_set(HI) & set(MAIN))
l078 = {t for t in M.months("1973-02", "2026-09") if any(add(t, -k) in set(XX["S"]) for k in range(1, 7)) and XX["T"][add(t, -1)]}
rep["refill"] = {"months": len(rs_c1), "monthsWithWlt1": sum(w(t) < 1 for t in rs_c1),
                 "avgWInRefill": float(np.mean([w(t) for t in rs_c1]))}
runs = R2.runs(set(rs_c1), MAIN)
rep["refillRuns"] = []
for r_ in runs:
    rep["refillRuns"].append({"first": r_[0], "last": r_[-1], "n": len(r_),
                              "c1OverB": (1 + M.cum([ser["C1"][t] for t in r_])) / (1 + M.cum([B[t] for t in r_])) - 1,
                              "mkt": M.cum([MKT[t] for t in r_]), "avgW": float(np.mean([w(t) for t in r_]))})
lg = lambda a, b, ts: float(sum(math.log(1 + a[t]) - math.log(1 + b[t]) for t in ts))  # noqa: E731
ov = [t for t in rs_c1 if t in l078]
nov = [t for t in rs_c1 if t not in l078]
rep["overlapL078"] = {"overlapMonths": len(ov), "nonOverlapMonths": len(nov),
                      "overlapLogDiff": lg(ser["C1"], B, ov), "nonOverlapLogDiff": lg(ser["C1"], B, nov),
                      "totalLogDiff": lg(ser["C1"], B, MAIN)}
# C2 降仓月
neg_ms = [t for t in MAIN if NEG.get(add(t, -1), False)]
rep["c2Cut"] = {"months": len(neg_ms), "binding": sum(w(t) > 0.5 for t in neg_ms),
                "logDiffVsC1": lg(ser["C2"], ser["C1"], neg_ms),
                "mktAvgInCutMonths": float(np.mean([MKT[t] for t in neg_ms])),
                "mktAvgAll": float(np.mean([MKT[t] for t in MAIN]))}
# 危机段
l061 = json.loads((R / "portfolio-modules-2026-11-29/results.json").read_text())
segs = [s for s in l061["crisis_table"] if s["first"] >= MAIN[0] and s["last"] <= MAIN[-1]]
rep["crises"] = [{"id": s["id"], "label": s["label"], "kind": s["kind"],
                  **{k: M.cum([ser[k][t] for t in M.months(s["first"], s["last"])]) for k in ["H", "B", "C1", "C2"]}} for s in segs]


# 描述性预测回归
def nw_reg(xd, ms_sig, h=3, lags=3):
    xs, ys = [], []
    for m in ms_sig:
        fut = [add(m, k) for k in range(1, h + 1)]
        if m not in xd or any(f not in MKT for f in fut):
            continue
        xs.append(xd[m])
        ys.append(sum(math.log(1 + MKT[f]) - math.log(1 + RF[f]) for f in fut))
    x, y = np.array(xs), np.array(ys)
    Xm = np.column_stack([np.ones_like(x), x])
    beta = np.linalg.lstsq(Xm, y, rcond=None)[0]
    u = y - Xm @ beta
    n = len(y)
    XtXi = np.linalg.inv(Xm.T @ Xm)
    S = (Xm * u[:, None]).T @ (Xm * u[:, None])
    for L in range(1, lags + 1):
        wl = 1 - L / (lags + 1)
        G = (Xm[L:] * u[L:, None]).T @ (Xm[:-L] * u[:-L, None])
        S += wl * (G + G.T)
    V = XtXi @ S @ XtXi
    r2 = 1 - (u @ u) / ((y - y.mean()) @ (y - y.mean()))
    # 标准化：x 增加一个标准差，未来 3 个月超额收益变化（百分点）
    return {"n": n, "beta": float(beta[1]), "t": float(beta[1] / math.sqrt(V[1, 1])), "r2": float(r2),
            "perSd": float(beta[1] * x.std(ddof=1) * 100), "from": ms_sig[0], "to": ms_sig[-1]}


rep["regressions"] = {
    "VRP": {"btz": nw_reg(X["vrp"], M.months("1990-01", "2007-12")), "post": nw_reg(X["vrp"], M.months("2008-01", "2026-06")),
            "full": nw_reg(X["vrp"], M.months("1990-01", "2026-06"))},
    "SKEW": {"full": nw_reg(X["skew"], M.months("1990-01", "2026-06")), "pre": nw_reg(X["skew"], M.months("1990-01", "2007-12")),
             "post": nw_reg(X["skew"], M.months("2008-01", "2026-06"))},
    "TS": {"full": nw_reg(X["ts"], M.months("2007-12", "2026-06"))},
}

# 复现核对：B、H 同窗口与 modules 直接计算
chk_ms = M.months("1990-02", "2026-05")
b_direct = M.run_portfolio(chk_ms, lambda t: {"MKT": D.w(t), "CASH": 1 - D.w(t)}, D.sleeves, 0.0005)
rep["reconcile"] = {"bCagrDiff": abs(cagr(run(eB, chk_ms), chk_ms) - cagr(b_direct, chk_ms)),
                    "modulesMaxDiff": D.extra["reconcile"]["maxDiff"]}


# ---------------------------------------------------------------- 探索
def explore(eid, label, efn, ms=MAIN, mf=None, extra=None):
    s_ = run(efn, ms, mf=mf)
    b_ = run(eB, ms) if ms != MAIN else B
    st_ = st(s_, ms)
    h1 = [t for t in ms if t <= "2008-05"]
    h2 = [t for t in ms if t >= "2008-06"]
    p10 = [t for t in ms if t >= "2010-01"]
    row = {"id": eid, "label": label, "window": [ms[0], ms[-1]], "cagr": st_["cagr"], "mdd": st_["mdd"], "sharpe": st_["sharpe"],
           "dB": st_["cagr"] - cagr(b_, ms), "dH": st_["cagr"] - cagr(MKT, ms), "dMdd": st_["mdd"] - mdd(b_, ms),
           "bCagr": cagr(b_, ms), "bMdd": mdd(b_, ms), "bSharpe": M.stats(b_, ms, RF)["sharpe"],
           "dB_h1": (cagr(run(efn, h1, mf=mf), h1) - cagr(run(eB, h1), h1)) if len(h1) >= 24 else None,
           "dB_h2": (cagr(run(efn, h2, mf=mf), h2) - cagr(run(eB, h2), h2)) if len(h2) >= 24 else None,
           "dB_post2010": cagr(run(efn, p10, mf=mf), p10) - cagr(run(eB, p10), p10),
           "avgEquity": avg_e(efn, ms)}
    if extra:
        row.update(extra(s_, ms))
    res["explore"].append(row)


def hi_q(q):
    return SG.expanding_hi(X["vrp"], q=q)


explore("X1", "高位阈值 70% 分位", make_c1(hi_q(0.70)))
explore("X2", "高位阈值 90% 分位", make_c1(hi_q(0.90)))
rs1 = refill_set(HI, 1, 1)
explore("X3", "只补满 1 个月", lambda t: 1.0 if t in rs1 else w(t))
rs6 = refill_set(HI, 1, 6)
explore("X4", "补满 6 个月", lambda t: 1.0 if t in rs6 else w(t))
explore("X5", "VRP 用三个月平均已实现方差", make_c1(SG.expanding_hi(X["vrp_rv3"])))
# X6 滚动 120 个月分位
vm = sorted(X["vrp"])
hi_roll = {}
for i, m in enumerate(vm):
    win = [X["vrp"][x] for x in vm[max(0, i - 119):i + 1]]
    hi_roll[m] = len(win) >= 60 and X["vrp"][m] >= float(np.quantile(win, 0.8))
explore("X6", "滚动 10 年分位", make_c1(hi_roll))
# X7 VXO 版
W7 = M.months("1986-02", "2021-12")
explore("X7", "VXO 版（1986 起，含 1987 年）", make_c1(SG.expanding_hi(X["vrp_vxo"])), ms=W7)
# X8 续持
rs8 = {t for t in refill_set(HI) if XX["T"].get(add(t, -1), False)}
explore("X8", "补满 + 上月末站在十个月均线上", lambda t: 1.0 if t in rs8 else w(t))
explore("X9a", "只做防守：VRP 为负 → 封顶 50%", lambda t: min(w(t), 0.5) if NEG.get(add(t, -1), False) else w(t))
explore("X9b", "只做防守：VRP 为负 → 封顶 30%", lambda t: min(w(t), 0.3) if NEG.get(add(t, -1), False) else w(t))
hi_sk = SG.expanding_hi(X["skew"])
explore("X10", "SKEW 高位降仓（封顶 50%）", lambda t: min(w(t), 0.5) if hi_sk.get(add(t, -1), False) else w(t))
explore("X11", "SKEW 高位补满 3 个月", make_c1(hi_sk))
W12 = M.months("2008-01", "2026-09")
inv = {m: v >= 1 for m, v in X["ts"].items()}
explore("X12", "期限结构倒挂降仓（封顶 50%）", lambda t: min(w(t), 0.5) if inv.get(add(t, -1), False) else w(t), ms=W12)
explore("X13", "期限结构倒挂后反向补满 3 个月", make_c1(inv), ms=W12)
rs_union = refill_set(HI) | l078
e14 = lambda t: 1.0 if t in rs_union else w(t)  # noqa: E731
e78 = lambda t: 1.0 if t in l078 else w(t)  # noqa: E731
r78 = run(e78, MAIN)
explore("X14", "L-078 R1 回补 ∪ VRP 补满", e14,
        extra=lambda s_, ms: {"dR1": cagr(s_, ms) - cagr(r78, ms), "r1Cagr": cagr(r78, ms), "r1Mdd": mdd(r78, ms)})
W15 = M.months("1990-02", "2026-05")
mf15 = lambda t, e: min(0.15, 1 - e)  # noqa: E731
r2_78 = run(e78, W15, mf=mf15)
explore("X15", "X14 + 管理期货补位（对 L-078 R2）", e14, ms=W15, mf=mf15,
        extra=lambda s_, ms: {"dR2": cagr(s_, ms) - cagr(r2_78, ms), "r2Cagr": cagr(r2_78, ms), "r2Mdd": mdd(r2_78, ms),
                              "dR2Mdd": mdd(s_, ms) - mdd(r2_78, ms)})

# ---------------------------------------------------------------- 事后补充（看过 X12 结果后加的，只描述，不参与任何判定）
x12f = lambda t, lag=1: min(w(t), 0.5) if inv.get(add(t, -lag), False) else w(t)  # noqa: E731
b12 = run(eB, W12)
s12 = run(x12f, W12)
cut12 = [t for t in W12 if inv.get(add(t, -1), False)]
l12 = run(lambda t: x12f(t, 2), W12)
ts_sig = M.months("2007-12", "2026-08")
inv_arr = [inv.get(m, False) for m in ts_sig]
nts = len(ts_sig)
pl12 = []
for tau in range(12, nts - 11):
    sh = {ts_sig[i]: inv_arr[(i - tau) % nts] for i in range(nts)}
    pl12.append(mdd(run(lambda t, sh=sh: min(w(t), 0.5) if sh.get(add(t, -1), False) else w(t), W12), W12))
mdd12 = mdd(s12, W12)
s_b12, s_s12 = st(b12, W12), st(s12, W12)
res["report"]["x12Followup"] = {
    "note": "看过 X12 结果后补充的描述，不是检验，不能据此采用",
    "cutMonths": [{"t": t, "w": w(t), "binding": w(t) > 0.5, "mkt": MKT[t]} for t in cut12],
    "bDd": [s_b12["ddPeak"], s_b12["ddTrough"]], "x12Dd": [s_s12["ddPeak"], s_s12["ddTrough"]],
    "lag1": {"cagr": cagr(l12, W12), "mdd": mdd(l12, W12)},
    "placeboMddP": (1 + sum(v >= mdd12 - 1e-15 for v in pl12)) / (1 + len(pl12)), "placeboN": len(pl12),
    "placeboMddMedian": float(np.median(pl12)),
}

(HERE / "results.json").write_text(json.dumps(res, ensure_ascii=False, indent=1, default=float) + "\n")
print(json.dumps({c: {"verdict": res["gates"][c]["verdict"], "failed": res["gates"][c]["failed"],
                      **{k: round(res["main"][c][k], 4) for k in ("cagr", "mdd", "sharpe")}} for c in CAND}, ensure_ascii=False))
print({k: {m: round(res["main"][k][m], 4) for m in ("cagr", "mdd", "sharpe")} for k in ("B", "H")})
