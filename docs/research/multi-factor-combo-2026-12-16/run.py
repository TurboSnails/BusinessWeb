#!/usr/bin/env python3
"""L-146 主实现：按 SPEC.md 计算三维多因子组合 C1 / C2 的门槛、全因子网格与报告项。

用法：research-py/.venv/bin/python -I docs/research/multi-factor-combo-2026-12-16/run.py
输出：同目录 results.json（只含汇总统计，不含月度序列——AQR 条款）。
"""
import itertools
import json
import sys
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
R = HERE.parent
sys.path.insert(0, str(R / "strategy-optimize-r2-2026-11-30"))
import numpy as np  # noqa: E402

import r2common as C  # noqa: E402

M = C.M
D, X = C.load()
MKT, RF = D.MKT, D.RF
H = MKT
MAIN = M.months("1987-01", M.MF_END)
H1, H2 = M.months("1987-01", "2006-09"), M.months("2006-10", M.MF_END)
POST10 = M.months("2010-01", M.MF_END)
LONG = M.months("1973-02", M.END)
SHARE = M.SHARE


# ---------------------------------------------------------------- 套（基础与成本翻倍、晚一个月）
def sleeves(cost2=False, lag=1):
    kms, K, sel, hold = D.extra["kf12"]
    S = dict(D.sleeves)
    if cost2:
        S["SEC"] = M.build_s1(kms, K, sel, hold, cost=0.002, fee=0.002, lag=lag)
        S["TILT"], _ = M._tilt(M.P["industry"], cost=0.002, fee=0.003 / 12)
        S["MF"] = M.build_mf(D.extra["tsmom"], RF, fee=0.03)
    elif lag != 1:
        S["SEC"] = M.build_s1(kms, K, sel, hold[lag - 1:], lag=lag)
    return S


S_BASE = sleeves()
S_LAG = sleeves(lag=2)
S_C2 = sleeves(cost2=True)


# ---------------------------------------------------------------- 回补集合（L-078 RF1，逐字沿用其定义）
def refill_set(lag_t=1, lo=1, hi=6):
    win = C.window_set(X["S"], lo, hi)
    return {t for t in LONG if t in win and X["T"][M.add_month(t, -lag_t)]}


RF1 = refill_set()
RF1_L = refill_set(lag_t=2, lo=2, hi=7)  # 与 L-078 晚一个月口径相同


# ---------------------------------------------------------------- 权重
def exposure(kind, t, lag):
    m = M.add_month(t, -lag)
    v = SHARE[D.TIER[m]]
    tr = 0.5 if D.signals["SPX_BREAK"][m] else 1.0
    refill = RF1 if lag == 1 else RF1_L
    if kind == "V":
        return v
    if kind == "VR":
        return 1.0 if t in refill else v
    if kind == "T":
        return tr
    if kind == "A":
        return (v + tr) / 2
    if kind == "AR":
        return 1.0 if t in refill else (v + tr) / 2
    if kind == "H":
        return 1.0
    raise ValueError(kind)


EQ = {"MKT": {"MKT": 1.0}, "SEC": {"SEC": 1.0}, "MIX": {"SEC": 0.5, "TILT": 0.5}}


def target(exp, eq, ne, lag=1):
    def f(t):
        e = exposure(exp, t, lag)
        s = min(0.15, 1 - e) if ne == "MF" else 0.0
        w = {k: e * x for k, x in EQ[eq].items()}
        if s:
            w["MF"] = s
        w["CASH"] = w.get("CASH", 0.0) + 1 - e - s
        return w
    return f


def run(exp, eq, ne, ms=MAIN, S=S_BASE, cost=0.0005, lag=1):
    return M.run_portfolio(ms, target(exp, eq, ne, lag), S, cost)


def st(series, ms):
    s = M.stats(series, ms, RF)
    return {k: s[k] for k in ("cagr", "mdd", "vol", "sharpe")}


def obj(c, b):
    """对对照 b：ΔCAGR、ΔMDD（更深为正）、是否 ΔCAGR > ΔMDD。"""
    dc = (c["cagr"] - b["cagr"]) * 100
    dm = (abs(c["mdd"]) - abs(b["mdd"])) * 100
    return {"dCagr": dc, "dMdd": dm, "pass": dc > dm}


def guard(c, b):
    return c["cagr"] >= b["cagr"] - 0.01


def avg_exposure(exp, ms, lag=1):
    return float(np.mean([exposure(exp, t, lag) for t in ms]))


# ---------------------------------------------------------------- 主数字
CANDS = {"C1": ("VR", "MIX", "MF"), "C2": ("AR", "MIX", "MF")}
REF = {"R2": ("VR", "MKT", "MF"), "B": ("V", "MKT", "CASH"), "K2": ("V", "SEC", "MF")}

ser = {"H": {t: H[t] for t in MAIN}}
for k, spec in {**CANDS, **REF}.items():
    ser[k] = run(*spec)

# 复现核对：R2、B、K2 与已发布数字
pub = json.loads((R / "strategy-optimize-r2-2026-11-30/results.json").read_text())
pub77 = json.loads((R / "strategy-optimize-2026-11-30/results.json").read_text())


def find_num(obj_, key):
    """在已发布 results.json 里找 main 统计（结构不完全相同，只取能找到的）。"""
    try:
        return obj_["main"][key]["cagr"], obj_["main"][key]["mdd"]
    except Exception:
        return None


recon = {"R2_pub": find_num(pub, "R2"), "B_pub": find_num(pub, "B"), "K2_pub": find_num(pub77, "K2")}
main = {k: st(v, MAIN) for k, v in ser.items()}
for k in ("R2", "B", "K2"):
    p = recon[f"{k}_pub"]
    if p:
        recon[f"{k}_diff"] = max(abs(main[k]["cagr"] - p[0]), abs(main[k]["mdd"] - p[1]))

# ---------------------------------------------------------------- 门槛
gates = {}
late_ref = run("VR", "MKT", "MF", S=S_LAG, lag=2)
c2_ref = run("VR", "MKT", "MF", S=S_C2, cost=0.001)
H_st = {"main": main["H"], "h1": st(H, H1), "h2": st(H, H2)}
for k, spec in CANDS.items():
    c = main[k]
    g = {"O1": obj(c, main["H"]), "O2": guard(c, main["H"]), "O3": obj(c, main["R2"])}
    halves = {}
    for nm, ms in (("h1", H1), ("h2", H2)):
        cs = st(ser[k], ms)
        halves[nm] = {"stat": cs, "H": H_st[nm], "O1": obj(cs, H_st[nm]), "O2": guard(cs, H_st[nm]),
                      "R2": st(ser["R2"], ms)}
    g["R1"] = {"detail": halves, "pass": all(h["O1"]["pass"] and h["O2"] for h in halves.values())}
    lt = st(run(*spec, S=S_LAG, lag=2), MAIN)
    lr = st(late_ref, MAIN)
    g["R2"] = {"stat": lt, "R2ref": lr, "O1": obj(lt, main["H"]), "O2": guard(lt, main["H"]), "O3": obj(lt, lr)}
    g["R2"]["pass"] = g["R2"]["O1"]["pass"] and g["R2"]["O2"] and g["R2"]["O3"]["pass"]
    ct = st(run(*spec, S=S_C2, cost=0.001), MAIN)
    cr = st(c2_ref, MAIN)
    g["R3"] = {"stat": ct, "R2ref": cr, "O1": obj(ct, main["H"]), "O2": guard(ct, main["H"]), "O3": obj(ct, cr)}
    g["R3"]["pass"] = g["R3"]["O1"]["pass"] and g["R3"]["O2"] and g["R3"]["O3"]["pass"]
    core = g["O1"]["pass"] and g["O2"]
    allr = g["O3"]["pass"] and g["R1"]["pass"] and g["R2"]["pass"] and g["R3"]["pass"]
    g["verdict"] = "历史未证伪（超预算 · 只按探索）" if core and allr else ("不比现行好 / 不稳" if core else "不通过")
    g["avgExposure"] = avg_exposure(spec[0], MAIN)
    gates[k] = g

# ---------------------------------------------------------------- 全因子网格
EXPS, EQS, NES = ["V", "VR", "T", "A", "AR"], ["MKT", "SEC", "MIX"], ["CASH", "MF"]
grid = []
for e, q, n in itertools.product(EXPS, EQS, NES):
    s = run(e, q, n)
    a = st(s, MAIN)
    p10 = st(s, POST10)
    grid.append({"exp": e, "eq": q, "ne": n, **a, "vsH": obj(a, main["H"]), "guard": guard(a, main["H"]),
                 "vsR2": obj(a, main["R2"]), "post2010": p10, "avgExp": avg_exposure(e, MAIN)})
for q in EQS:  # 一直满仓、只换股票内容
    s = run("H", q, "CASH")
    a = st(s, MAIN)
    grid.append({"exp": "FULL", "eq": q, "ne": "-", **a, "vsH": obj(a, main["H"]), "guard": guard(a, main["H"]),
                 "vsR2": obj(a, main["R2"]), "post2010": st(s, POST10), "avgExp": 1.0})

# 边际贡献：固定其他两维，换这一维
G = {(g["exp"], g["eq"], g["ne"]): g for g in grid}
marg = {}
for dim, opts in (("exp", EXPS), ("eq", EQS), ("ne", NES)):
    rows = []
    others = [x for x in (("exp", EXPS), ("eq", EQS), ("ne", NES)) if x[0] != dim]
    for o1, o2 in itertools.product(others[0][1], others[1][1]):
        row = {}
        for o in opts:
            key = {dim: o, others[0][0]: o1, others[1][0]: o2}
            gg = G[(key["exp"], key["eq"], key["ne"])]
            row[o] = (gg["cagr"], gg["mdd"])
        rows.append(row)
    marg[dim] = {o: {"cagr": float(np.mean([r[o][0] for r in rows])), "mdd": float(np.mean([r[o][1] for r in rows]))}
                 for o in opts}

# ---------------------------------------------------------------- 危机段 / 牛段 / 子段
SEGS = [("1987 股灾", "1987-09", "1987-11"), ("1990", "1990-06", "1990-10"), ("2000–02", "2000-09", "2002-09"),
        ("2008", "2007-11", "2009-02"), ("2020", "2020-02", "2020-03"), ("2022", "2022-01", "2022-09"),
        ("牛 1990s", "1990-11", "1998-06"), ("牛 2002–07", "2002-10", "2007-10"), ("牛 2009–20", "2009-03", "2020-01"),
        ("牛 2020–21", "2020-04", "2021-12"), ("牛 2022-10 起", "2022-10", "2026-05")]
segs = []
for nm, a, b in SEGS:
    ms = M.months(a, b)
    segs.append({"name": nm, "from": a, "to": b, **{k: M.cum([ser[k][t] for t in ms]) for k in ser}})

post10 = {k: st(v, POST10) for k, v in ser.items()}

# 长窗口 1973-02 至 2026-09：管理期货换现金（MF → CASH），非股票全部现金
long = {"H": st(H, LONG)}
for k, (e, q, n) in {**CANDS, **REF}.items():
    long[k] = st(run(e, q, "CASH", ms=LONG), LONG)
long_segs = []
for nm, a, b in [("1973–74", "1973-01", "1974-09"), ("1987 股灾", "1987-09", "1987-11"), ("2000–02", "2000-09", "2002-09"),
                 ("2008", "2007-11", "2009-02"), ("2020", "2020-02", "2020-03"), ("2022", "2022-01", "2022-09")]:
    ms = [t for t in M.months(a, b) if t in set(LONG)]
    row = {"name": nm, "H": M.cum([H[t] for t in ms])}
    for k, (e, q, n) in {**CANDS, **REF}.items():
        s = run(e, q, "CASH", ms=LONG)
        row[k] = M.cum([s[t] for t in ms])
    long_segs.append(row)

# 相关矩阵（超额于现金）
corr_ms = MAIN
names = ["MKT", "SEC", "TILT", "MF"]
mat = np.array([[S_BASE[n][t] - RF[t] for t in corr_ms] for n in names])
corr = np.corrcoef(mat).round(3).tolist()
# 截面腿相对大盘的超额相关
rel = np.array([[S_BASE[n][t] - MKT[t] for t in corr_ms] for n in ("SEC", "TILT")])
corr_rel = float(np.corrcoef(rel)[0, 1])

out = {"spec_sha256": "3c4d6936499dfda52366f7f1c2f2f52a46355917a5190e7746d9b795f80eaad1",
       "window": [MAIN[0], MAIN[-1], len(MAIN)], "reconcile": recon, "main": main, "gates": gates,
       "grid": grid, "gridCells": len(grid), "marginal": marg, "segments": segs, "post2010": post10,
       "long": {"window": [LONG[0], LONG[-1]], "stats": long, "segments": long_segs},
       "corr": {"names": names, "excessCash": corr, "secVsTiltRelMkt": corr_rel},
       "refillMonthsMain": sum(1 for t in MAIN if t in RF1)}
(HERE / "results.json").write_text(json.dumps(out, ensure_ascii=False, indent=1))


def f(x):
    return f"{x * 100:6.2f}%"


print("复现核对", json.dumps(recon, ensure_ascii=False))
for k in ("H", "B", "R2", "K2", "C1", "C2"):
    s = main[k]
    print(f"{k:3s} 年化 {f(s['cagr'])} 回撤 {f(s['mdd'])} 波动 {f(s['vol'])} 夏普 {s['sharpe']:.3f}")
for k, g in gates.items():
    print(k, g["verdict"], "O1", g["O1"], "O2", g["O2"], "O3", g["O3"], "R1", g["R1"]["pass"], "R2", g["R2"]["pass"],
          "R3", g["R3"]["pass"], "avgExp", round(g["avgExposure"], 3))
