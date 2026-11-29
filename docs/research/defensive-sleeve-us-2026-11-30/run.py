#!/usr/bin/env python3
"""L-085 主实现：按 SPEC.md（冻结提交 da6c449b）计算 C1、C2 的进攻型门槛、报告项与探索网格。

用法：research-py/.venv/bin/python -I docs/research/defensive-sleeve-us-2026-11-30/run.py
输出：同目录 results.json（只含汇总统计，不含月度序列——AQR 条款）。
"""
import csv
import json
import math
import sys
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import numpy as np  # noqa: E402

import dscommon as C  # noqa: E402

M = C.M
D, X = C.load()
RF, MKT = D.RF, D.MKT
H = MKT
S = C.with_fees(D)
S["TIP"] = X["TIP"]
S2 = C.with_fees(D, 2.0)
MAIN = M.months("1987-01", M.MF_END)
H1, H2 = M.months("1987-01", "2006-09"), M.months("2006-10", M.MF_END)
PRE, POST = M.months("1987-01", "2009-12"), M.months("2010-01", M.MF_END)
COST = 0.0005
REAL = {"MF": 0.5, "GOLDF": 0.5}
BONDS = {"BONDF": 1.0}


# ---------------------------------------------------------------- 状态与权重
def bond_state_c1(m, n=36):
    key = "RHO" if n == 36 else f"RHO{n}"
    return X[key][m] < 0


def bond_state_c2(m, th=C.PI_TH):
    return X["PI"][m] <= th


def rule_from(ind_fn, on=BONDS, off=REAL):
    return lambda m: on if ind_fn(m) else off


def port(rule, lag=1):
    """收益月 t：股票 w(t)（信号月 t−lag 的档位），非股票 n = 1 − w 按 rule(信号月 t−lag) 分配。"""
    def f(t):
        m = M.add_month(t, -lag)
        w = D.w(t, lag)
        n = 1 - w
        out = {"MKT": w}
        for k, v in rule(m).items():
            out[k] = out.get(k, 0.0) + v * n
        return out
    return f


def run(f, ms, sleeves=S, cost=COST):
    return M.run_portfolio(ms, f, sleeves, cost)


def st(series, ms):
    return M.stats(series, ms, RF)


def dd_dates(series, ms):
    w, pk, pkm, best = 1.0, 1.0, M.add_month(ms[0], -1), (0.0, None, None)
    for t in ms:
        w *= 1 + series[t]
        if w > pk:
            pk, pkm = w, t
        d = w / pk - 1
        if d < best[0]:
            best = (d, pkm, t)
    return {"mdd": best[0], "peak": best[1], "trough": best[2]}


def cum(series, ms):
    return M.cum([series[t] for t in ms])


B_RULE = lambda m: {"CASH": 1.0}  # noqa: E731
C1_RULE = rule_from(bond_state_c1)
C2_RULE = rule_from(bond_state_c2)

B = run(port(B_RULE), MAIN)
E1 = run(lambda t: {"MKT": D.w(t), **({"MF": min(0.15, 1 - D.w(t))} if D.w(t) < 1 else {}),
                    "CASH": 1 - D.w(t) - min(0.15, 1 - D.w(t))}, MAIN, D.sleeves)
CANDS = {"C1": run(port(C1_RULE), MAIN), "C2": run(port(C2_RULE), MAIN)}
RULES = {"C1": C1_RULE, "C2": C2_RULE}
IND = {"C1": bond_state_c1, "C2": bond_state_c2}

# L-078 R2（参照）：用 r2common 与 L-078 run.py 同一写法重算
sys.path.insert(0, str(M.R / "strategy-optimize-r2-2026-11-30"))
import r2common as R2C  # noqa: E402  （与 dscommon 共用同一个 modules 模块对象，AQR 路径已修正）

_, X2 = R2C.load()
_win = R2C.window_set(X2["S"], 1, 6)
REFILL = {t for t in M.months("1973-02", M.END) if t in _win and X2["T"][M.add_month(t, -1)]}


def r2_target(t):
    e = 1.0 if t in REFILL else D.w(t)
    s = min(0.15, 1 - e)
    out = {"MKT": e, "CASH": 1 - e - s}
    if s:
        out["MF"] = s
    return out


R2 = run(r2_target, MAIN, D.sleeves)

res = {"study": "L-085", "spec": "docs/research/defensive-sleeve-us-2026-11-30/SPEC.md（冻结 da6c449b）",
       "nature": "历史检验（美国 1987–2026、管理期货、5 年期国债、黄金均已被多项研究看过），最高只能判「历史未证伪」",
       "type": {"C1": "进攻型", "C2": "进攻型"},
       "attribution": "数据：AQR Capital Management, LLC.（TSMOM 因子）；Kenneth R. French Data Library；FRED（CPIAUCSL、5 年期国债收益率）；Bundesbank / LBMA 金价；Yahoo Finance（TIP）",
       "note": "只含汇总统计，不含任何月度序列或净值（AQR 条款）",
       "windows": {"main": [MAIN[0], MAIN[-1], len(MAIN)], "h1": [H1[0], H1[-1], len(H1)], "h2": [H2[0], H2[-1], len(H2)]},
       "fees": C.FEE}

# ---------------------------------------------------------------- 复现核对（SPEC 第 4 节）
l078 = json.loads((M.R / "strategy-optimize-r2-2026-11-30/results.json").read_text())["main"]
chk = {}
for name, ser, tol in (("B", B, 1e-12), ("H", H, 1e-12), ("E1", E1, 1e-9), ("R2", R2, 1e-9)):
    s_ = st(ser, MAIN)
    d = max(abs(s_[k] - l078[name][k]) for k in ("cagr", "mdd", "sharpe", "vol"))
    if d > tol:
        M.stop(f"{name} 与 L-078 不一致 {d}")
    chk[name] = d
res["reconcile"] = {"vsL078": chk, "l061_maxdiff": D.extra["reconcile"]["maxDiff"]}

# ---------------------------------------------------------------- 主门槛
main = {n: {**st(s_, MAIN), "dd": dd_dates(s_, MAIN)} for n, s_ in (("B", B), ("H", H), ("E1", E1), ("R2", R2))}
gates = {}
for name, k in CANDS.items():
    sk, sb = st(k, MAIN), main["B"]
    main[name] = {**sk, "dd": dd_dates(k, MAIN)}
    g = {"O1": sk["cagr"] >= sb["cagr"] + 0.01, "O2": sk["mdd"] >= sb["mdd"] - 0.03, "O3": sk["sharpe"] >= sb["sharpe"]}
    halves, ok = {}, True
    for hn, hm in (("h1", H1), ("h2", H2)):
        # SPEC 第 1 节：每个窗口单独从首月模拟（首月换手记 0）
        kh, bh = run(port(RULES[name]), hm), run(port(B_RULE), hm)
        a, b_ = st(kh, hm), st(bh, hm)
        halves[hn] = {"cand": a, "B": b_, "H": st(H, hm), "dCagr": a["cagr"] - b_["cagr"], "dMdd": a["mdd"] - b_["mdd"],
                      "cand_dd": dd_dates(kh, hm), "B_dd": dd_dates(bh, hm)}
        ok &= a["cagr"] - b_["cagr"] > 0 and a["mdd"] >= b_["mdd"] - 0.06
    g["R1"] = ok
    gates[name] = {"basic": g, "halves": halves}

# R2 晚一个月
B_L = run(port(B_RULE, lag=2), MAIN)
for name in CANDS:
    k = run(port(RULES[name], lag=2), MAIN)
    sk, sb = st(k, MAIN), st(B_L, MAIN)
    gates[name]["late"] = {"cand": sk, "B": sb, "cand_dd": dd_dates(k, MAIN), "B_dd": dd_dates(B_L, MAIN)}
    gates[name]["basic"]["R2"] = sk["cagr"] >= sb["cagr"] + 0.01 and sk["mdd"] >= sb["mdd"] - 0.03

# R3 安慰剂：状态指示序列循环平移
DOM = M.months("1986-12", "2026-04")
taus = list(range(12, len(DOM) - 12 + 1))
act, shifts = {}, {}
for name in CANDS:
    arr = np.array([IND[name](m) for m in DOM])
    act[name] = main[name]["cagr"]
    vals = []
    for tau in taus:
        sh = dict(zip(DOM, np.roll(arr, tau).tolist()))
        vals.append(M.cagr(list(run(port(rule_from(lambda m, sh=sh: sh[m])), MAIN).values())))
    shifts[name] = vals
pv = lambda arr, a: (1 + sum(1 for x in arr if x >= a - 1e-15)) / (1 + len(arr))  # noqa: E731
p = {n: pv(shifts[n], act[n]) for n in CANDS}
order = sorted(p.items(), key=lambda x: x[1])
holm, acc = {}, 0.0
for i, (n, pp) in enumerate(order):
    acc = max(acc, min(1.0, pp * (len(order) - i)))
    holm[n] = acc
for n in CANDS:
    gates[n]["placebo"] = {"p": p[n], "holm": holm[n], "shifts": len(taus), "actual": act[n],
                           "median": float(np.median(shifts[n])), "p90": float(np.percentile(shifts[n], 90)),
                           "min": float(np.min(shifts[n])), "max": float(np.max(shifts[n]))}
    gates[n]["basic"]["R3"] = holm[n] <= 0.10

# R4 去掉最好一年
for name, k in CANDS.items():
    yrs = {}
    for t in MAIN:
        yrs.setdefault(t[:4], []).append(t)
    diff = {y: math.log(1 + cum(k, v)) - math.log(1 + cum(B, v)) for y, v in yrs.items()}
    best = max(diff, key=diff.get)
    rest = [t for t in MAIN if t[:4] != best]
    a, b_ = M.cagr([k[t] for t in rest]), M.cagr([B[t] for t in rest])
    gates[name]["dropBestYear"] = {"year": best, "logDiff": diff[best], "cand": a, "B": b_, "d": a - b_,
                                   "top3": sorted(diff.items(), key=lambda x: -x[1])[:3],
                                   "yearsWon": sum(1 for v in diff.values() if v > 1e-12), "years": len(diff)}
    gates[name]["basic"]["R4"] = a - b_ > 0

# R5 成本翻倍
B_c2 = run(port(B_RULE), MAIN, S2, 0.001)
for name in CANDS:
    k = run(port(RULES[name]), MAIN, S2, 0.001)
    sk, sb = st(k, MAIN), st(B_c2, MAIN)
    gates[name]["cost2"] = {"cand": sk, "B": sb}
    gates[name]["basic"]["R5"] = sk["cagr"] >= sb["cagr"] + 0.01 and sk["mdd"] >= sb["mdd"] - 0.03

for n in CANDS:
    g = gates[n]["basic"]
    need = ["O1", "O2", "O3", "R1", "R2", "R3", "R4", "R5"]
    failed = [x for x in need if not g[x]]
    v = "历史未证伪" if not failed else ("部分成立（历史）" if g["O1"] and g["O2"] and g["O3"] else "不通过")
    gates[n]["failed"], gates[n]["verdict"] = failed, v
res["main"], res["gates"] = main, gates

# ---------------------------------------------------------------- 报告项
rep = {}
SER = (("H", H), ("B", B), ("E1", E1), ("R2", R2), ("C1", CANDS["C1"]), ("C2", CANDS["C2"]))
rep["subperiods"] = {sn: {n: {**st(s_, ms), "dd": dd_dates(s_, ms)} for n, s_ in SER}
                     for sn, ms in (("pre2010", PRE), ("post2010", POST))}

# 状态占比、切换、按状态拆分
states = {}
for name in CANDS:
    flags = {t: IND[name](M.add_month(t, -1)) for t in MAIN}
    rr = C.runs_of(flags, MAIN)
    byst = {}
    for lab, val in (("bond", True), ("real", False)):
        ms = [t for t in MAIN if flags[t] == val]
        row = {"months": len(ms)}
        for a in ("BONDF", "MF", "GOLDF", "CASH", "MKT"):
            rs = [S[a][t] for t in ms]
            row[a] = {"annRet": M.cagr(rs) if ms else None,
                      "corrMKT": float(np.corrcoef(rs, [MKT[t] for t in ms])[0, 1]) if a not in ("MKT", "CASH") and len(ms) > 2 else None}
        byst[lab] = row
    states[name] = {"bondShare": sum(flags.values()) / len(MAIN), "switches": len(rr) - 1,
                    "runs": [[a, b_, n_, "bond" if v else "real"] for a, b_, n_, v in rr], "byState": byst,
                    "avgWeights": {a: float(np.mean([port(RULES[name])(t).get(a, 0.0) for t in MAIN])) for a in ("MKT", "BONDF", "MF", "GOLDF")}}
rep["states"] = states

# B 的回撤段与 2022 年
diag = json.loads((HERE / "diag.json").read_text())
eps = []
for e in diag["B_drawdowns"]:
    ms = M.months(M.add_month(e["peak"], 1), e["trough"])
    eps.append({"peak": e["peak"], "trough": e["trough"], **{n: cum(s_, ms) for n, s_ in SER}})
y22 = M.months("2022-01", "2022-12")
eps.append({"peak": "2021-12", "trough": "2022-12", "label": "2022 全年", **{n: cum(s_, y22) for n, s_ in SER}})
rep["episodes"] = eps

# 利率上行月（L-030 定义，事后）
yld = {}
with open(M.P["bond"], newline="") as f:
    for rec in csv.DictReader(f):
        yld[rec["date"][:7]] = float(rec["yield"])
rising = [t for t in MAIN if M.add_month(t, 12) in yld and M.add_month(t, -12) in yld
          and yld[M.add_month(t, 12)] - yld[M.add_month(t, -12)] >= 1.0]
rep["risingRate"] = {"months": len(rising), "share": len(rising) / len(MAIN),
                     **{n: float(np.mean([s_[t] - B[t] for t in rising]) * 12) for n, s_ in SER if n != "B"}}

# 年度
yrs = {}
for t in MAIN:
    yrs.setdefault(t[:4], []).append(t)
rep["years"] = [{"year": y, **{n: cum(s_, v) for n, s_ in SER}} for y, v in yrs.items()]
res["report"] = rep


# ---------------------------------------------------------------- 探索网格（SPEC 第 5 节）
def static(f_bond):
    mix = {"BONDF": f_bond, "MF": (1 - f_bond) / 2, "GOLDF": (1 - f_bond) / 2}
    return lambda m: mix


f1, f2 = states["C1"]["bondShare"], states["C2"]["bondShare"]
THIRDS = {"BONDF": 1 / 3, "MF": 1 / 3, "GOLDF": 1 / 3}
EXP = {
    "X1": ("一直放 5 年期国债", lambda m: BONDS),
    "X2": ("一直一半管理期货一半黄金", lambda m: REAL),
    "X3a": (f"静态混合（国债 {f1:.0%}，与 C1 平均占比相同）", static(f1)),
    "X3b": (f"静态混合（国债 {f2:.0%}，与 C2 平均占比相同）", static(f2)),
    "X4": ("相关为负放国债，否则现金", rule_from(bond_state_c1, off={"CASH": 1.0})),
    "X5": ("相关为负放国债，否则只放管理期货", rule_from(bond_state_c1, off={"MF": 1.0})),
    "X6": ("相关为负放国债，否则只放黄金", rule_from(bond_state_c1, off={"GOLDF": 1.0})),
    "X7a": ("C1，相关窗口 24 个月", rule_from(lambda m: bond_state_c1(m, 24))),
    "X7b": ("C1，相关窗口 60 个月", rule_from(lambda m: bond_state_c1(m, 60))),
    "X8a": ("C2，通胀阈值 2.5%", rule_from(lambda m: bond_state_c2(m, 0.025))),
    "X8b": ("C2，通胀阈值 4%", rule_from(lambda m: bond_state_c2(m, 0.04))),
    "X9": ("两票：相关为负且通胀 ≤ 3% 才放国债", rule_from(lambda m: bond_state_c1(m) and bond_state_c2(m))),
    "X10": ("静态三等分：国债、管理期货、黄金", lambda m: THIRDS),
    "X11": ("相关为负放国债，否则管理期货 / 黄金 / 现金各 1/3", rule_from(bond_state_c1, off={"MF": 1 / 3, "GOLDF": 1 / 3, "CASH": 1 / 3})),
}
sb_main = main["B"]
exp = {}
for code, (label, rule) in EXP.items():
    r = run(port(rule), MAIN)
    s_ = st(r, MAIN)
    exp[code] = {"label": label, "window": [MAIN[0], MAIN[-1]], **s_, "dd": dd_dates(r, MAIN),
                 "dB": s_["cagr"] - sb_main["cagr"], "ddDiff": s_["mdd"] - sb_main["mdd"],
                 "dSharpe": s_["sharpe"] - sb_main["sharpe"],
                 "h1dB": st(run(port(rule), H1), H1)["cagr"] - gates["C1"]["halves"]["h1"]["B"]["cagr"],
                 "h2dB": st(run(port(rule), H2), H2)["cagr"] - gates["C1"]["halves"]["h2"]["B"]["cagr"],
                 "post2010dB": st(r, POST)["cagr"] - st(B, POST)["cagr"]}

# X12 TIPS（2004-01 至 2026-05）
W12 = M.months("2004-01", M.MF_END)
B12, C112 = run(port(B_RULE), W12), run(port(C1_RULE), W12)
x12 = {"X12a": ("一直放 TIPS（2004 年起）", lambda m: {"TIP": 1.0}),
       "X12b": ("相关为负放国债，否则 TIPS（2004 年起）", rule_from(bond_state_c1, off={"TIP": 1.0}))}
sb12 = st(B12, W12)
for code, (label, rule) in x12.items():
    r = run(port(rule), W12)
    s_ = st(r, W12)
    exp[code] = {"label": label, "window": [W12[0], W12[-1]], **s_, "dd": dd_dates(r, W12),
                 "dB": s_["cagr"] - sb12["cagr"], "ddDiff": s_["mdd"] - sb12["mdd"], "dSharpe": s_["sharpe"] - sb12["sharpe"],
                 "sameWindow": {"B": sb12, "C1": st(C112, W12)}}

# X13 长窗口 1975-02 至 2026-09，不用管理期货
W13 = M.months("1975-02", M.END)
B13 = run(port(B_RULE), W13)
X1_13 = run(port(lambda m: BONDS), W13)
r13 = run(port(rule_from(bond_state_c1, off={"GOLDF": 0.5, "CASH": 0.5})), W13)
s13, sb13 = st(r13, W13), st(B13, W13)
exp["X13"] = {"label": "长窗口 1975–2026，相关为负放国债，否则一半黄金一半现金", "window": [W13[0], W13[-1]], **s13,
              "dd": dd_dates(r13, W13), "dB": s13["cagr"] - sb13["cagr"], "ddDiff": s13["mdd"] - sb13["mdd"],
              "dSharpe": s13["sharpe"] - sb13["sharpe"],
              "sameWindow": {"B": sb13, "X1": st(X1_13, W13), "H": st(H, W13)},
              "pre1987dB": st(r13, M.months("1975-02", "1986-12"))["cagr"] - st(B13, M.months("1975-02", "1986-12"))["cagr"]}
res["explore"] = exp

(HERE / "results.json").write_text(json.dumps(res, ensure_ascii=False, indent=1))
pr = lambda s_: f"{s_['cagr']*100:.2f}% / {s_['mdd']*100:.2f}% / {s_['sharpe']:.3f}"  # noqa: E731
for n in ("B", "H", "E1", "R2", "C1", "C2"):
    print(n, pr(main[n]), main[n]["dd"]["peak"], main[n]["dd"]["trough"])
for n in CANDS:
    print(n, gates[n]["verdict"], gates[n]["failed"], json.dumps(gates[n]["basic"]), "p", round(p[n], 3), "holm", round(holm[n], 3))
    print("  halves", {h: (round(v["dCagr"] * 100, 2), round(v["dMdd"] * 100, 2)) for h, v in gates[n]["halves"].items()},
          "late", pr(gates[n]["late"]["cand"]), "vs", pr(gates[n]["late"]["B"]),
          "cost2", pr(gates[n]["cost2"]["cand"]), "vs", pr(gates[n]["cost2"]["B"]),
          "drop", gates[n]["dropBestYear"]["year"], round(gates[n]["dropBestYear"]["d"] * 100, 2))
for c, e in exp.items():
    print(c, e["label"], f"{e['cagr']*100:.2f} {e['mdd']*100:.2f} sh {e['sharpe']:.3f} dB {e['dB']*100:+.2f} dd {e['ddDiff']*100:+.2f}")
