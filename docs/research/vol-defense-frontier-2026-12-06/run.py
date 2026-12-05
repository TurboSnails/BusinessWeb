#!/usr/bin/env python3
"""L-132 主实现：按冻结 SPEC（提交 5ae16f93c）计算 C1 低波股票部分、C2 湍流减半、门槛、报告项与探索格 → results.json。

用法：research-py/.venv/bin/python -I run.py
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import numpy as np

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import common as C  # noqa: E402

M = C.M
D = C.load_modules()
IND = C.Industry()
RF = D.RF
END = M.END
MS = M.months("1973-02", END)
H1, H2 = MS[:322], MS[322:]
MS_LAG = M.months("1973-03", END)
MF_MS = M.months("1987-01", M.MF_END)
SPLIT = {"C1": "2007-01", "C2": "2010-10"}


def st(series, ms):
    s = M.stats(series, ms, RF)
    return {k: (float(v) if k != "n" else v) for k, v in s.items()}


def run(ms, fn, extra=None, cost=0.0005):
    sl = dict(D.sleeves)
    if extra:
        sl.update(extra)
    return M.run_portfolio(ms, lambda t: {k: v for k, v in fn(t).items() if v != 0}, sl, cost)


# ---------------------------------------------------------------- 信号
TURB_D = C.sector_turbulence(D)
FLAG = C.turb_flags(TURB_D)
FLAG90 = C.turb_flags(TURB_D, q=0.90)
TURB_A = C.asset_turbulence(D)
FLAG_A = C.turb_flags(TURB_A)


def h(flags, t, lag=1):
    s = M.add_month(t, -lag)
    if s not in flags:
        M.stop(f"湍流信号缺 {s}")
    return 0.5 if flags[s] else 1.0


# ---------------------------------------------------------------- 组合
def B(ms, lag=1, cost=0.0005):
    return run(ms, lambda t: {"MKT": D.w(t, lag), "CASH": 1 - D.w(t, lag)}, cost=cost)


def Hs(ms):
    return {t: D.MKT[t] for t in ms}


def C1(ms, lag=1, cost=0.0005, lvcost=0.001, fee=0.0015 / 12, chooser=None, mix=1.0):
    LV = C.build_lv(IND, ms, lag=lag, cost=lvcost, fee=fee, chooser=chooser)
    return run(ms, lambda t: {"LV": D.w(t, lag) * mix, "MKT": D.w(t, lag) * (1 - mix), "CASH": 1 - D.w(t, lag)},
               {"LV": LV}, cost=cost)


def C2(ms, lag=1, cost=0.0005, flags=None):
    f = FLAG if flags is None else flags
    return run(ms, lambda t: {"MKT": D.w(t, lag) * h(f, t, lag), "CASH": 1 - D.w(t, lag) * h(f, t, lag)}, cost=cost)


def eq_c2(ms, lag=1, flags=None):
    f = FLAG if flags is None else flags
    return [D.w(t, lag) * h(f, t, lag) for t in ms]


def scaled_B(ms, k):
    return run(ms, lambda t: {"MKT": k * D.w(t), "CASH": 1 - k * D.w(t)})


# ---------------------------------------------------------------- 门槛工具
def gate_core(c, b):
    return {"dMDD": c["mdd"] - b["mdd"], "dCAGR": c["cagr"] - b["cagr"], "dSharpe": c["sharpe"] - b["sharpe"]}


def episodes(series, ms, depth=-0.10):
    """B 的回撤段：从高点后第一个月到收复高点（含）或窗口末；段内最深 ≤ depth。"""
    nav, pk, out, cur = 1.0, 1.0, [], None
    for t in ms:
        nav *= 1 + series[t]
        if nav < pk:
            if cur is None:
                cur = {"months": [], "trough": 0.0}
            cur["months"].append(t)
            cur["trough"] = min(cur["trough"], nav / pk - 1)
        else:
            if cur is not None:
                cur["months"].append(t)
                out.append(cur)
                cur = None
            pk = nav
    if cur is not None:
        out.append(cur)
    return [e for e in out if e["trough"] <= depth]


def r4(cs, bs, ms):
    eps = episodes(bs, ms)
    rows = []
    for e in eps:
        rows.append({"from": e["months"][0], "to": e["months"][-1], "troughB": e["trough"],
                     "cumC": M.cum([cs[t] for t in e["months"]]), "cumB": M.cum([bs[t] for t in e["months"]])})
    for r in rows:
        r["contrib"] = r["cumC"] - r["cumB"]
    best = max(rows, key=lambda r: r["contrib"])
    drop = set(M.months(best["from"], best["to"]))
    keep = [t for t in ms if t not in drop]
    d = M.mdd([cs[t] for t in keep]) - M.mdd([bs[t] for t in keep])
    return {"episodes": rows, "removed": [best["from"], best["to"]], "dMDD": d, "pass": d > 0}


def judge(name, c_main, b_main, d3_pass, d3_info, halves, lag, cost2, r3p, r4res, recent):
    D1 = c_main["mdd"] - b_main["mdd"] >= 0.03
    D2 = c_main["cagr"] >= b_main["cagr"] - 0.005
    R1 = all(x["c"]["mdd"] - x["b"]["mdd"] > 0 and x["c"]["cagr"] >= x["b"]["cagr"] - 0.010 for x in halves)
    R2 = lag["c"]["mdd"] - lag["b"]["mdd"] >= 0.03 and lag["c"]["cagr"] >= lag["b"]["cagr"] - 0.005
    R3 = r3p <= 0.025
    R5 = cost2["c"]["mdd"] - cost2["b"]["mdd"] >= 0.03 and cost2["c"]["cagr"] >= cost2["b"]["cagr"] - 0.005
    R6 = recent["c"]["mdd"] - recent["b"]["mdd"] > 0 and recent["c"]["cagr"] >= recent["b"]["cagr"] - 0.010
    g = {"D1": D1, "D2": D2, "D3": d3_pass, "R1": R1, "R2": R2, "R3": R3, "R4": r4res["pass"], "R5": R5, "R6": R6}
    if not (D1 and D2 and d3_pass):
        grade = "不通过"
    elif all(g.values()):
        grade = "历史未证伪"
    else:
        grade = "部分成立（历史）"
    return {"gates": g, "grade_surface": grade, "grade_official": "探索（超预算，不判等级）", "d3": d3_info}


def pair(cfun, bfun, ms):
    c, b = cfun(ms), bfun(ms)
    return {"c": st(c, ms), "b": st(b, ms)}


res = {"spec_commit": "5ae16f93c", "window": [MS[0], MS[-1], len(MS)], "halves": [[H1[0], H1[-1]], [H2[0], H2[-1]]],
       "reconcile_maxDiff": D.extra["reconcile"]["maxDiff"]}

# ---------------------------------------------------------------- 主窗口
b_main_s = B(MS)
b_main = st(b_main_s, MS)
h_main = st(Hs(MS), MS)
c1_s, c2_s = C1(MS), C2(MS)
c1_main, c2_main = st(c1_s, MS), st(c2_s, MS)
res["main"] = {"B": b_main, "H": h_main, "C1": c1_main, "C2": c2_main}

# D3
vol_c1 = c1_main["vol"]
if vol_c1 >= b_main["vol"]:
    k, bk = 1.0, b_main
else:
    lo, hi = 0.0, 1.0
    for _ in range(80):
        mid = (lo + hi) / 2
        if st(scaled_B(MS, mid), MS)["vol"] < vol_c1:
            lo = mid
        else:
            hi = mid
    k = (lo + hi) / 2
    bk = st(scaled_B(MS, k), MS)
d3_c1 = {"k": k, "Bk": bk, "pass": c1_main["cagr"] > bk["cagr"]}
eqB = [D.w(t) for t in MS]
cfac = sum(eq_c2(MS)) / sum(eqB)
bs = st(scaled_B(MS, cfac), MS)
d3_c2 = {"c": cfac, "Bs": bs, "pass": c2_main["cagr"] > bs["cagr"]}

# R1 / R2 / R5 / R6
halves = {"C1": [pair(C1, B, x) for x in (H1, H2)], "C2": [pair(C2, B, x) for x in (H1, H2)]}
lag = {"C1": {"c": st(C1(MS_LAG, lag=2), MS_LAG), "b": st(B(MS_LAG, lag=2), MS_LAG)},
       "C2": {"c": st(C2(MS_LAG, lag=2), MS_LAG), "b": st(B(MS_LAG, lag=2), MS_LAG)}}
b2 = st(B(MS, cost=0.001), MS)
cost2 = {"C1": {"c": st(C1(MS, cost=0.001, lvcost=0.002, fee=0.003 / 12), MS), "b": b2},
         "C2": {"c": st(C2(MS, cost=0.001), MS), "b": b2}}
RECENT = {"2015": M.months("2015-01", END), "2020": M.months("2020-01", END), "2023": M.months("2023-01", END)}
recent = {}
for key, ms in RECENT.items():
    recent[key] = {"B": st(B(ms), ms), "H": st(Hs(ms), ms), "C1": st(C1(ms), ms), "C2": st(C2(ms), ms)}

# R3 C1 随机行业
rng = np.random.default_rng(20261206)
elig = {}
for t in MS:
    cand, _ = IND.eligible_and_vol(t)
    elig[t] = cand
rand_mdd = []
for i in range(1000):
    picks = {t: [int(x) for x in rng.choice(elig[t], size=10, replace=False)] for t in MS}
    s = C1(MS, chooser=lambda tt, P=picks: P[tt])
    rand_mdd.append(M.mdd([s[t] for t in MS]))
p_c1 = (1 + sum(1 for x in rand_mdd if x >= c1_main["mdd"])) / 1001

# R3 C2 循环平移
sig_ms = M.months("1973-01", M.add_month(END, -1))
fl = [FLAG[m] for m in sig_ms]
N = len(sig_ms)
shift_mdd = []
for kk in range(1, N):
    f2 = {sig_ms[i]: fl[(i + kk) % N] for i in range(N)}
    s = C2(MS, flags=f2)
    shift_mdd.append(M.mdd([s[t] for t in MS]))
p_c2 = (1 + sum(1 for x in shift_mdd if x >= c2_main["mdd"])) / N
ps = sorted([("C1", p_c1), ("C2", p_c2)], key=lambda x: x[1])
holm = {ps[0][0]: min(1, ps[0][1] * 2)}
holm[ps[1][0]] = min(1, max(holm[ps[0][0]], ps[1][1]))
r3 = {"C1": {"p": p_c1, "holm2": holm["C1"], "randMDD_median": float(np.median(rand_mdd)),
             "randMDD_p10": float(np.quantile(rand_mdd, 0.1)), "randMDD_p90": float(np.quantile(rand_mdd, 0.9))},
      "C2": {"p": p_c2, "holm2": holm["C2"], "shiftMDD_median": float(np.median(shift_mdd)), "nShifts": N - 1},
      "threshold": 0.025}

# R4
r4s = {"C1": r4(c1_s, b_main_s, MS), "C2": r4(c2_s, b_main_s, MS)}

rows15 = {"C1": {"c": recent["2015"]["C1"], "b": recent["2015"]["B"]},
          "C2": {"c": recent["2015"]["C2"], "b": recent["2015"]["B"]}}
res["verdict"] = {
    "C1": judge("C1", c1_main, b_main, d3_c1["pass"], d3_c1, halves["C1"], lag["C1"], cost2["C1"], p_c1, r4s["C1"], rows15["C1"]),
    "C2": judge("C2", c2_main, b_main, d3_c2["pass"], d3_c2, halves["C2"], lag["C2"], cost2["C2"], p_c2, r4s["C2"], rows15["C2"]),
}
res["robust"] = {"halves": halves, "lag": lag, "cost2": cost2, "r3": r3, "r4": r4s}
res["recent"] = recent

# ---------------------------------------------------------------- 报告项
rep = {}
for nm, sp in SPLIT.items():
    pre = M.months("1973-02", M.add_month(sp, -1))
    post = M.months(sp, END)
    f = C1 if nm == "C1" else C2
    rep[f"pub_{nm}"] = {"split": sp, "pre": {"C": st(f(pre), pre), "B": st(B(pre), pre), "H": st(Hs(pre), pre)},
                        "post": {"C": st(f(post), post), "B": st(B(post), post), "H": st(Hs(post), post)}}
NAMED = {"1987": ("1987-09", "1987-11"), "2008": ("2007-11", "2009-02"), "2020": ("2020-01", "2020-03"),
         "2022": ("2022-01", "2022-09")}
rep["named_crises"] = {k: {"B": M.cum([b_main_s[t] for t in M.months(*v)]), "C1": M.cum([c1_s[t] for t in M.months(*v)]),
                           "C2": M.cum([c2_s[t] for t in M.months(*v)]), "H": M.cum([D.MKT[t] for t in M.months(*v)])}
                       for k, v in NAMED.items()}
rep["episodes"] = [{"from": e["from"], "to": e["to"], "troughB": e["troughB"], "B": e["cumB"], "C1": e["cumC"],
                    "C2": next(x["cumC"] for x in r4s["C2"]["episodes"] if x["from"] == e["from"])}
                   for e in r4s["C1"]["episodes"]]
LVm = C.build_lv(IND, MS)
x = np.array([LVm[t] - RF[t] for t in MS])
y = np.array([D.MKT[t] - RF[t] for t in MS])
beta = float(np.cov(x, y, ddof=1)[0, 1] / np.var(y, ddof=1))
rep["lv"] = {"beta": beta, "corr": float(np.corrcoef(x, y)[0, 1]), "LV": st(LVm, MS), "MKT": st(Hs(MS), MS)}
# 换手：重算行业内换手均值
mem_prev, tos = None, []
for t in MS:
    mem = set(IND.members(t))
    if mem_prev is not None:
        tos.append(len(mem - mem_prev) / 10)
    mem_prev = mem
rep["lv"]["annual_member_turnover"] = float(np.mean(tos) * 12)
rep["lv"]["members_last"] = [IND.names[i] for i in IND.members(MS[-1])]
# 湍流重合
turb_m = [m for m in sig_ms if FLAG[m]]
brk = D.signals["SPX_BREAK"]
defset = {m for m in sig_ms if D.TIER[m] in ("lean-defense", "defense")}
over = [m for m in turb_m if brk.get(m) or m in defset]
base = sum(1 for m in sig_ms if brk.get(m) or m in defset) / N
flag_non = {m: (FLAG[m] and not (brk.get(m) or m in defset)) for m in FLAG}
c2_non = C2(MS, flags=flag_non)
rep["turbulence"] = {"n": len(turb_m), "share": len(turb_m) / N, "overlap": len(over) / max(1, len(turb_m)),
                     "base_rate": base, "nonOverlapOnly": st(c2_non, MS), "months": turb_m,
                     "first_flag_month": min(FLAG)}
res["report"] = rep

# ---------------------------------------------------------------- 探索
NDQ = C.ndq_monthly()
ex = {}
ex["X1"] = {"study": "lab-spx-qqq-tilt", "window": [MS[0], MS[-1]],
            "X": st(run(MS, lambda t: {"MKT": 0.7 * D.w(t), "NDQ": 0.3 * D.w(t), "CASH": 1 - D.w(t)}, {"NDQ": NDQ}), MS),
            "B": b_main}
ex["X2"] = {"study": "lab-factor-sleeve-us", "window": [MS[0], MS[-1]], "X": st(C1(MS, mix=0.5), MS), "B": b_main}
LVmf = C.build_lv(IND, MF_MS)
bmf = st(B(MF_MS), MF_MS)
e1 = st(run(MF_MS, lambda t: {"MKT": D.w(t), "MF": min(0.15, 1 - D.w(t)), "CASH": 1 - D.w(t) - min(0.15, 1 - D.w(t))}), MF_MS)
ex["X3"] = {"study": "lab-strategy-optimize", "window": [MF_MS[0], MF_MS[-1]],
            "X": st(run(MF_MS, lambda t: {"LV": D.w(t), "MF": min(0.15, 1 - D.w(t)),
                                          "CASH": 1 - D.w(t) - min(0.15, 1 - D.w(t))}, {"LV": LVmf}), MF_MS),
            "B": bmf, "E1": e1, "C1": st(C1(MF_MS), MF_MS)}
ex["X4"] = {"study": "lab-defensive-sleeve", "window": [MF_MS[0], MF_MS[-1]],
            "X": st(run(MF_MS, lambda t: {"MKT": D.w(t) * h(FLAG, t), "MF": D.w(t) * (1 - h(FLAG, t)),
                                          "CASH": 1 - D.w(t)}), MF_MS),
            "B": bmf, "C2": st(C2(MF_MS), MF_MS)}
ex["X5"] = {"study": "lab-vol-confirm", "window": [MS[0], MS[-1]], "X": st(C2(MS, flags=FLAG90), MS), "B": b_main,
            "nFlag": sum(1 for m in sig_ms if FLAG90[m])}
MS_A = M.months(M.add_month(min(FLAG_A), 1), END)
ex["X6"] = {"study": "lab-multi-asset", "window": [MS_A[0], MS_A[-1]], "X": st(C2(MS_A, flags=FLAG_A), MS_A),
            "B": st(B(MS_A), MS_A), "C2": st(C2(MS_A), MS_A),
            "nFlag": sum(1 for m in FLAG_A if FLAG_A[m] and m <= M.add_month(END, -1))}
ex["X7"] = {"study": "lab-vol-target", "window": [MS[0], MS[-1]], "LV": st(LVm, MS), "MKT": st(Hs(MS), MS)}
ex["X8"] = {"study": "lab-drawdown-control", "window": [MS[0], MS[-1]],
            "X": st(run(MS, lambda t: {"LV": D.w(t) * h(FLAG, t), "CASH": 1 - D.w(t) * h(FLAG, t)},
                        {"LV": LVm}), MS), "B": b_main}
etf = {s: C.etf_monthly(s) for s in ("USMV", "SPLV", "SPY")}
start = M.add_month(max(etf["USMV"][1], etf["SPLV"][1]), 1)
EMS = [t for t in M.months(start, END) if all(t in etf[s][0] for s in etf)]
x9 = {"study": "lab-factor-sleeve-us", "window": [EMS[0], EMS[-1]]}
for s in ("USMV", "SPLV", "SPY"):
    x9[s] = st(run(EMS, lambda t: {s: D.w(t), "CASH": 1 - D.w(t)}, {s: etf[s][0]}), EMS)
    x9[s + "_hold"] = st(etf[s][0], EMS)
x9["B"] = st(B(EMS), EMS)
ex["X9"] = x9
res["explore"] = ex

# ---------------------------------------------------------------- 事后敏感性（不在 SPEC 内，看过结果后加；只描述，不判）
kms, K, _, _ = D.extra["kf12"]
rows_k = {m: list(K[j]) for j, m in enumerate(kms)}
sens = []
for win in (60, 120, 240):
    dd = C.turbulence(rows_k, kms, win=win)
    for q in (0.70, 0.75, 0.80, 0.85, 0.90):
        fq = C.turb_flags(dd, q=q, min_n=120)
        s = C2(MS, flags=fq)
        sl = C2(MS_LAG, lag=2, flags=fq)
        sens.append({"win": win, "q": q, "main": st(s, MS), "lag": st(sl, MS_LAG),
                     "flagged1987_09": bool(fq.get("1987-09")), "flagged2020_01": bool(fq.get("2020-01"))})
res["posthoc_sensitivity"] = {"note": "看过主结果后加的 15 格（窗口 × 分位），只描述，不判、不能采用", "B": b_main,
                              "B_lag": lag["C2"]["b"], "rows": sens}
res["signal_now"] = {"last_signal_month": max(FLAG), "turbulent": FLAG[max(FLAG)],
                     "last12": {m: FLAG[m] for m in sorted(FLAG)[-12:]}}

(HERE / "results.json").write_text(json.dumps(res, ensure_ascii=False, indent=1) + "\n")


def P(v):
    return f"{v * 100:.2f}%"


print("B", P(b_main["cagr"]), P(b_main["mdd"]), round(b_main["sharpe"], 3))
for nm, c in (("C1", c1_main), ("C2", c2_main)):
    print(nm, P(c["cagr"]), P(c["mdd"]), round(c["sharpe"], 3), res["verdict"][nm]["gates"], res["verdict"][nm]["grade_surface"])
print("p", p_c1, p_c2)
