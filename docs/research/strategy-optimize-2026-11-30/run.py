#!/usr/bin/env python3
"""L-077 主实现：按 SPEC.md（冻结提交 f6ec1011）计算 K1、K2 的门槛、报告项与探索网格。

用法：research-py/.venv/bin/python -I docs/research/strategy-optimize-2026-11-30/run.py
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

import modules as M  # noqa: E402

D = M.load()
MKT, RF, S = D.MKT, D.RF, D.sleeves
kms, K, SEL, HOLD = D.extra["kf12"]
MAIN = M.months("1987-01", M.MF_END)
H1, H2 = M.months("1987-01", "2006-09"), M.months("2006-10", M.MF_END)
LONG = M.months("1973-02", M.END)
COST = 0.0005
SEED = 20261130

# ---------------------------------------------------------------- 候选与基准（SPEC 第 2 节）
def tgt_B(lag=1):
    return lambda t: {"MKT": D.w(t, lag), "CASH": 1 - D.w(t, lag)}


def tgt_K1(lag=1, sec="SEC"):
    return lambda t: {sec: D.w(t, lag), "CASH": 1 - D.w(t, lag)}


def tgt_K2(lag=1, sec="SEC", mf="MF"):
    def f(t):
        w = D.w(t, lag)
        s = min(0.15, 1 - w)
        return {sec: w, mf: s, "CASH": 1 - w - s}
    return f


def run(tgt, ms, sleeves=S, cost=COST):
    return M.run_portfolio(ms, tgt, sleeves, cost)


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


H = MKT
B = run(tgt_B(), MAIN)  # 主窗口单独模拟：首月换手记 0（SPEC 第 1 节）
K1 = run(tgt_K1(), MAIN)
K2 = run(tgt_K2(), MAIN)
B_LONG, K1_LONG = run(tgt_B(), LONG), run(tgt_K1(), LONG)
CANDS = {"K1": K1, "K2": K2}


def gate_basic(k, b, ms):
    sk, sb, sh = st(k, ms), st(b, ms), st(H, ms)
    return sk, sb, sh, {
        "G1": sk["cagr"] > sb["cagr"] and sk["cagr"] > sh["cagr"] and sk["mdd"] > sh["mdd"],
        "G2": sk["mdd"] >= sb["mdd"] - 0.01,
    }


res = {"study": "L-077", "spec": "docs/research/strategy-optimize-2026-11-30/SPEC.md（冻结 f6ec1011）",
       "nature": "历史检验（美国 1973–2026 与各模块均已反复使用），最高只能判「历史未证伪」",
       "attribution": "数据：AQR Capital Management, LLC.（TSMOM 因子）；Kenneth R. French Data Library；FRED（DGS5）；World Bank（金银月均价）",
       "note": "只含汇总统计，不含任何月度序列或净值（AQR 条款）",
       "reconcile": {"s1_rebuild_maxdiff": D.extra["s1_rebuild_maxdiff"], "l061_maxdiff": D.extra["reconcile"]["maxDiff"]},
       "windows": {"main": [MAIN[0], MAIN[-1], len(MAIN)], "h1": [H1[0], H1[-1], len(H1)], "h2": [H2[0], H2[-1], len(H2)],
                   "long": [LONG[0], LONG[-1], len(LONG)]}}

# ---------------------------------------------------------------- 主窗口与各门槛
main = {"B": st(B, MAIN), "H": st(H, MAIN), "B_dd": dd_dates(B, MAIN), "H_dd": dd_dates(H, MAIN)}
gates = {}
for name, k in CANDS.items():
    sk, sb, sh, g = gate_basic(k, B, MAIN)
    main[name] = sk
    main[name + "_dd"] = dd_dates(k, MAIN)
    halves = {}
    ok3 = True
    for hn, hm in (("h1", H1), ("h2", H2)):
        a, b_, h_ = st(k, hm), st(B, hm), st(H, hm)
        halves[hn] = {"cand": a, "B": b_, "H": h_, "dCagrB": a["cagr"] - b_["cagr"], "dCagrH": a["cagr"] - h_["cagr"],
                      "cand_dd": dd_dates(k, hm), "B_dd": dd_dates(B, hm)}
        ok3 &= a["cagr"] > b_["cagr"] and a["mdd"] >= b_["mdd"] - 0.01
    g["G3"] = ok3
    gates[name] = {"basic": g, "halves": halves}

# G4 晚一个月
S_late = dict(S)
S_late["SEC_L"] = M.build_s1(kms, K, SEL, M.months("1927-08", M.END), lag=2)
B_L = run(tgt_B(2), MAIN, S_late)
late = {"K1": run(tgt_K1(2, "SEC_L"), MAIN, S_late), "K2": run(tgt_K2(2, "SEC_L"), MAIN, S_late)}
for name, k in late.items():
    sk, sb, sh, g = gate_basic(k, B_L, MAIN)
    gates[name]["late"] = {"cand": sk, "B": sb, "H": sh}
    gates[name]["basic"]["G4"] = g["G1"] and g["G2"]

# G5 安慰剂
rng = np.random.default_rng(SEED)
perms = [rng.permutation(11) for _ in range(1000)]
act = {n: st(CANDS[n], MAIN)["cagr"] for n in CANDS}
lab = {"K1": [], "K2": []}
for p in perms:
    Sp = dict(S)
    Sp["SECP"] = M.build_s1(kms, K, SEL, HOLD, perm=p)
    lab["K1"].append(M.cagr(list(run(tgt_K1(1, "SECP"), MAIN, Sp).values())))
    lab["K2"].append(M.cagr(list(run(tgt_K2(1, "SECP"), MAIN, Sp).values())))
mfv = np.array([S["MF"][t] for t in MAIN])
shift_vals = []
for kk in range(24, len(MAIN) - 24 + 1):
    Ss = dict(S)
    Ss["MFS"] = dict(zip(MAIN, np.roll(mfv, kk).tolist()))
    shift_vals.append(M.cagr(list(run(tgt_K2(1, "SEC", "MFS"), MAIN, Ss).values())))
pv = lambda arr, a: (1 + sum(1 for x in arr if x >= a - 1e-15)) / (1 + len(arr))
pK1 = pv(lab["K1"], act["K1"])
pK2L, pK2T = pv(lab["K2"], act["K2"]), pv(shift_vals, act["K2"])
pK2 = max(pK2L, pK2T)
order = sorted([("K1", pK1), ("K2", pK2)], key=lambda x: x[1])
holm, run_ = {}, 0.0
for i, (n, p) in enumerate(order):
    run_ = max(run_, min(1.0, p * (2 - i)))
    holm[n] = run_
placebo = {
    "K1": {"label_p": pK1, "label_median": float(np.median(lab["K1"])), "label_p90": float(np.percentile(lab["K1"], 90)),
           "actual": act["K1"], "draws": len(perms), "holm": holm["K1"]},
    "K2": {"label_p": pK2L, "label_median": float(np.median(lab["K2"])), "time_p": pK2T, "time_median": float(np.median(shift_vals)),
           "time_shifts": len(shift_vals), "p": pK2, "actual": act["K2"], "holm": holm["K2"]},
}
for n in CANDS:
    gates[n]["basic"]["G5"] = holm[n] <= 0.10
    gates[n]["placebo"] = placebo[n]


# G6 去掉最好一年
def drop_best_year(k, b, ms):
    yrs = {}
    for t in ms:
        yrs.setdefault(t[:4], []).append(t)
    diff = {y: math.log(1 + M.cum([k[t] for t in v])) - math.log(1 + M.cum([b[t] for t in v])) for y, v in yrs.items()}
    best = max(diff, key=diff.get)
    rest = [t for t in ms if t[:4] != best]
    a, b_, h_ = M.cagr([k[t] for t in rest]), M.cagr([b[t] for t in rest]), M.cagr([H[t] for t in rest])
    top3 = sorted(diff.items(), key=lambda x: -x[1])[:3]
    return {"year": best, "logDiff": diff[best], "cand": a, "B": b_, "H": h_, "pass": a > b_ and a > h_,
            "top3": [[y, v] for y, v in top3], "yearsWon": sum(1 for v in diff.values() if v > 0), "years": len(diff)}


for n, k in CANDS.items():
    gates[n]["dropBest"] = drop_best_year(k, B, MAIN)
    gates[n]["basic"]["G6"] = gates[n]["dropBest"]["pass"]

# G7 成本翻倍
S_c2 = dict(S)
S_c2["SEC2"] = M.build_s1(kms, K, SEL, HOLD, cost=0.002, fee=0.002)
S_c2["MF2"] = M.build_mf(D.extra["tsmom"], RF, fee=0.03)
B_c2 = run(tgt_B(), MAIN, S_c2, 0.001)
c2 = {"K1": run(tgt_K1(1, "SEC2"), MAIN, S_c2, 0.001), "K2": run(tgt_K2(1, "SEC2", "MF2"), MAIN, S_c2, 0.001)}
for n, k in c2.items():
    sk, sb, sh, g = gate_basic(k, B_c2, MAIN)
    gates[n]["cost2"] = {"cand": sk, "B": sb, "H": sh}
    gates[n]["basic"]["G7"] = g["G1"] and g["G2"]

# G8 长窗口（K1）
sk, sb, sh = st(K1_LONG, LONG), st(B_LONG, LONG), st(H, LONG)
gates["K1"]["long"] = {"cand": sk, "B": sb, "H": sh, "cand_dd": dd_dates(K1_LONG, LONG), "B_dd": dd_dates(B_LONG, LONG)}
gates["K1"]["basic"]["G8"] = sk["cagr"] > sb["cagr"] and sk["cagr"] > sh["cagr"] and sk["mdd"] >= sb["mdd"] - 0.01

# 结论（SPEC 第 4 节）
for n in CANDS:
    g = gates[n]["basic"]
    need = ["G1", "G2", "G3", "G4", "G5", "G6", "G7"] + (["G8"] if n == "K1" else [])
    failed = [x for x in need if not g[x]]
    if not failed:
        v = "历史未证伪"
    elif g["G1"] and g["G2"]:
        v = "部分成立（历史）"
    else:
        v = "不通过"
    gates[n]["failed"] = failed
    gates[n]["verdict"] = v
res["main"] = main
res["gates"] = gates

# ---------------------------------------------------------------- 报告项
rep = {}
# 套间成本 0：与 L-061 / L-055 对齐
B0 = run(tgt_B(), MAIN, S, 0.0)
E1_l055 = run(lambda t: {"MKT": D.w(t), "MF": min(0.15, 1 - D.w(t)), "CASH": 1 - D.w(t) - min(0.15, 1 - D.w(t))}, MAIN, S, 0.0)
l055 = json.loads((M.R / "managed-futures-2026-11-28/results.json").read_text())["E1_report"]["cand"]
e1s = st(E1_l055, MAIN)
if abs(e1s["cagr"] - l055["cagr"]) > 1e-6 or abs(e1s["mdd"] - l055["mdd"]) > 1e-6:
    M.stop(f"E1 与 L-055 不一致 {e1s['cagr']} {l055['cagr']}")
rep["noCost"] = {"B": st(B0, MAIN), "K1": st(run(tgt_K1(), MAIN, S, 0.0), MAIN), "K2": st(run(tgt_K2(), MAIN, S, 0.0), MAIN),
                 "E1_L055": e1s, "E1_L055_published": [l055["cagr"], l055["mdd"]]}

# 子期
subs = {"pre2010": M.months("1987-01", "2009-12"), "post2010": M.months("2010-01", M.MF_END), "post2011": M.months("2011-01", M.MF_END)}
rep["subperiods"] = {sn: {n: st(s_, ms) for n, s_ in (("B", B), ("H", H), ("K1", K1), ("K2", K2))} for sn, ms in subs.items()}

# 危机段（L-061，1987 起 7 段）+ 牛段
l061 = json.loads(M.P["l061"].read_text())
segs = [c for c in l061["crisis_table"] if c["first"] >= "1987-01" and c["last"] <= M.MF_END]
rep["crises"] = [{"id": c["id"], "first": c["first"], "last": c["last"],
                  **{n: M.cum([s_[t] for t in M.months(c["first"], c["last"])]) for n, s_ in (("B", B), ("H", H), ("K1", K1), ("K2", K2))}}
                 for c in segs]
diag = json.loads((HERE / "diag.json").read_text())
bulls = [s for s in diag["segments"] if s["kind"] == "bull" and s["first"] >= "1987-01" and s["last"] <= M.MF_END]
rep["bulls"] = [{"first": s["first"], "last": s["last"],
                 **{n: M.cum([s_[t] for t in M.months(s["first"], s["last"])]) for n, s_ in (("B", B), ("H", H), ("K1", K1), ("K2", K2))}}
                for s in bulls]
last_bull = M.months("2022-10", M.MF_END)
rep["bulls"].append({"first": "2022-10", "last": M.MF_END, "partial": True,
                     **{n: M.cum([s_[t] for t in last_bull]) for n, s_ in (("B", B), ("H", H), ("K1", K1), ("K2", K2))}})

# 年度
yrs = {}
for t in MAIN:
    yrs.setdefault(t[:4], []).append(t)
rep["years"] = [{"year": y, **{n: M.cum([s_[t] for t in v]) for n, s_ in (("B", B), ("H", H), ("K1", K1), ("K2", K2))}} for y, v in yrs.items()]

# 档位条件表（描述）
tier_tab = {}
for tier in ["offense", "lean-offense", "neutral", "lean-defense", "defense"]:
    ms = [t for t in LONG if D.tier(t) == tier]
    row = {"months": len(ms)}
    for code, base in (("SEC", MKT), ("TILT", S["TILT_M"]), ("MF", RF), ("BOND", RF), ("GOLD", RF), ("MKT", RF)):
        xs = [S[code][t] - base[t] for t in ms if t in S[code]]
        row[code] = {"n": len(xs), "annMean": float(np.mean(xs) * 12) if xs else None}
    tier_tab[tier] = row
rep["tierTable"] = tier_tab


# 可投资性：9 只板块 SPDR
def etf_s1():
    ETFS = ["XLB", "XLE", "XLF", "XLI", "XLK", "XLP", "XLU", "XLV", "XLY"]
    px = {}
    with open(M.R / "sector-rotation-2026-11-26/inputs/processed/etf_month_end_adjclose.csv", newline="") as f:
        for rec in csv.DictReader(f):
            px[rec["month"]] = {k: (float(v) if v else None) for k, v in rec.items() if k != "month"}
    ms = sorted(px)
    ret = {b: {k: (px[b][k] / px[a][k] - 1) if px[a][k] and px[b][k] else None for k in ETFS + ["SPY"]} for a, b in zip(ms, ms[1:])}
    em = [m for m in sorted(ret) if m >= "1999-01"]
    idx = [np.ones(9)]
    for m in em:
        idx.append(idx[-1] * (1 + np.array([ret[m][k] for k in ETFS])))
    sel = {}
    for j, m in enumerate(em):
        pos = j + 1
        if pos - 12 < 0:
            continue
        mom = idx[pos - 1] / idx[pos - 12] - 1
        sel[m] = sorted(range(9), key=lambda i: (-mom[i], ETFS[i]))[:3]
    hold = M.months("2000-01", "2026-09")
    W = np.zeros((len(hold), 9))
    for i, t in enumerate(hold):
        for k in sel[M.add_month(t, -1)]:
            W[i, k] = 1 / 3
    Rm = np.array([[ret[t][k] for k in ETFS] for t in hold])
    gross = (W * Rm).sum(1)
    drift = W[:-1] * (1 + Rm[:-1])
    drift /= drift.sum(1, keepdims=True)
    net = gross - np.concatenate([[0.0], 0.0005 * np.abs(W[1:] - drift).sum(1)])
    return dict(zip(hold, net.tolist())), {t: ret[t]["SPY"] for t in hold}


SEC_ETF, SPY = etf_s1()
chk = M.cagr([SEC_ETF[t] for t in M.months("2000-01", "2026-09")])
l037 = json.loads(M.P["sec"].read_text())["main"]["S1"]["etf"]["vsSPY"]["full"]["cand"]["cagr"]
if abs(chk - l037) > 1e-9:
    M.stop(f"ETF S1 与 L-037 不一致 {chk} {l037}")
S_e = dict(S)
S_e["SEC_ETF"], S_e["SPY"] = SEC_ETF, SPY
EW = M.months("2000-01", M.MF_END)
rep["etf"] = {"window": [EW[0], EW[-1], len(EW)], "etf_s1_cagr_check": [chk, l037],
              "B": st(run(tgt_B(), EW), EW), "B_spy": st(run(lambda t: {"SPY": D.w(t), "CASH": 1 - D.w(t)}, EW, S_e), EW),
              "H": st(H, EW), "SPY": st(SPY, EW),
              "K1_kf": st(run(tgt_K1(), EW), EW), "K1_etf": st(run(tgt_K1(1, "SEC_ETF"), EW, S_e), EW),
              "K2_kf": st(run(tgt_K2(), EW), EW), "K2_etf": st(run(tgt_K2(1, "SEC_ETF"), EW, S_e), EW)}
res["report"] = rep

# ---------------------------------------------------------------- 探索网格（SPEC 第 6 节）
J = D.signals["J"]
first_j = {m for m in J if M.add_month(m, -1) not in J}
silver_months = {M.add_month(m, k) for m in first_j for k in (2, 3)}
BOND_UP, SPX_BREAK = D.signals["BOND_UP"], D.signals["SPX_BREAK"]


def invvol(codes, t):
    w = {}
    for c in codes:
        xs = [S[c][M.add_month(t, -k)] for k in range(1, 37)]
        w[c] = 1 / float(np.std(xs, ddof=1))
    tot = sum(w.values())
    return {c: v / tot for c, v in w.items()}


def best36(codes, t):
    def c36(c):
        return M.cum([S[c][M.add_month(t, -k)] for k in range(1, 37)])
    return max(codes, key=lambda c: (c36(c), -codes.index(c)))


def e1(t):
    w = D.w(t)
    return {("SEC" if w >= 0.85 else "MKT"): w, "CASH": 1 - w}


def e2(t):
    w = D.w(t)
    return {("TILT" if w <= 0.50 else "MKT"): w, "CASH": 1 - w}


def e5(t):
    w = D.w(t)
    h = 0.5 * (1 - w)
    up = BOND_UP[M.add_month(t, -1)]
    return {"MKT": w, "MF": h, ("BOND" if up else "CASH"): h}


def e6(t):
    w = D.w(t)
    if SPX_BREAK[M.add_month(t, -1)]:
        w = min(w, 0.5)
    return {"MKT": w, "CASH": 1 - w}


def e7(t):
    w = D.w(t)
    return {("SILVER" if t in silver_months else "MKT"): w, "CASH": 1 - w}


def e9(t):
    w = D.w(t)
    iv = invvol(["MF", "BOND", "GOLD"], t)
    return {"SEC": w, **{c: (1 - w) * v for c, v in iv.items()}}


def e10(t):
    w = D.w(t)
    eq = best36(["MKT", "SEC", "TILT"], t)
    df = best36(["CASH", "MF", "BOND"], t)
    out = {eq: w}
    out[df] = out.get(df, 0) + 1 - w
    return out


def e14(t):
    w = D.w(t)
    s = min(0.15, 1 - w)
    rest = 1 - w - s
    up = BOND_UP[M.add_month(t, -1)]
    out = {("SILVER" if t in silver_months else "SEC"): w, "MF": s}
    out["BOND" if up else "CASH"] = rest
    return out


GRID = {
    "E1": ("板块轮动只在偏进攻 / 进攻档", e1),
    "E2": ("防守倾斜只在偏防守 / 防守档", e2),
    "E3": ("现金部分全部放管理期货", lambda t: {"MKT": D.w(t), "MF": 1 - D.w(t)}),
    "E4": ("现金部分一半放管理期货", lambda t: {"MKT": D.w(t), "MF": 0.5 * (1 - D.w(t)), "CASH": 0.5 * (1 - D.w(t))}),
    "E5": ("防守部分一半趋势国债 + 一半管理期货", e5),
    "E6": ("破位封顶 50%", e6),
    "E6b": ("美股上限 80%", lambda t: {"MKT": 0.8 * D.w(t), "CASH": 1 - 0.8 * D.w(t)}),
    "E7": ("恐慌窗口（金银比 + 波动双高）股票换白银两个月", e7),
    "E8": ("风险平价：板块、管理期货、国债、黄金（不看档位）", lambda t: invvol(["SEC", "MF", "BOND", "GOLD"], t)),
    "E9": ("档位 + 非股票部分风险平价（股票腿板块轮动）", e9),
    "E10": ("元动量：股票腿与防守部分各选过去 36 个月最强", e10),
    "E11": ("一半板块一半宽基 + 管理期货补位", lambda t: {"SEC": 0.5 * D.w(t), "MKT": 0.5 * D.w(t), "MF": min(0.15, 1 - D.w(t)),
                                                    "CASH": 1 - D.w(t) - min(0.15, 1 - D.w(t))}),
    "E12": ("股票腿 20% 换海外风格轮动", lambda t: {"MKT": 0.8 * D.w(t), "STY": 0.2 * D.w(t), "CASH": 1 - D.w(t)}),
    "E13": ("现金部分一半放黄金", lambda t: {"MKT": D.w(t), "GOLD": 0.5 * (1 - D.w(t)), "CASH": 0.5 * (1 - D.w(t))}),
    "E14": ("全部叠加：K2 + 趋势国债 + 白银窗口", e14),
}
grid = {}
for code, (label, fn) in GRID.items():
    # E12 从 1991-11（STY 起点）；E8–E10 从 1990-01（MF 满 36 个月历史，CLARIFY-1）
    ms = M.months("1991-11", M.MF_END) if code == "E12" else M.months("1990-01", M.MF_END) if code in ("E8", "E9", "E10") else MAIN
    r = run(fn, ms)
    s_, sb, sh = st(r, ms), st(B, ms), st(H, ms)
    hs = {}
    for hn, hm in (("h1", [t for t in H1 if t in r]), ("h2", H2)):
        hs[hn] = st(r, hm)["cagr"] - st(B, hm)["cagr"]
    post = M.months("2011-01", M.MF_END)
    grid[code] = {"label": label, "window": [ms[0], ms[-1], len(ms)], "cand": s_, "B": sb, "H": sh,
                  "dCagrB": s_["cagr"] - sb["cagr"], "dCagrH": s_["cagr"] - sh["cagr"], "dMddB": s_["mdd"] - sb["mdd"],
                  "dCagrB_h1": hs["h1"], "dCagrB_h2": hs["h2"],
                  "dCagrB_post2011": st(r, post)["cagr"] - st(B, post)["cagr"],
                  "meetsGoal": s_["cagr"] > sh["cagr"] and s_["mdd"] > sh["mdd"]}
res["explore"] = grid

# 事后体检（只针对探索里最有意思的 E3；看过网格结果后才决定做，不能据此采用）
def e3(lag=1, mf="MF"):
    return lambda t: {"MKT": D.w(t, lag), mf: 1 - D.w(t, lag)}


E3 = run(e3(), MAIN)
chk = {"note": "看过探索网格后才做的事后体检，套用 K 的门槛只作参考，不能据此采用"}
chk["halves"] = {hn: {"dCagrB": st(E3, hm)["cagr"] - st(B, hm)["cagr"], "mdd": st(E3, hm)["mdd"], "B_mdd": st(B, hm)["mdd"],
                      "dCagrH": st(E3, hm)["cagr"] - st(H, hm)["cagr"]} for hn, hm in (("h1", H1), ("h2", H2))}
chk["main_dd"] = dd_dates(E3, MAIN)
e3l = st(run(e3(2), MAIN), MAIN)
chk["late"] = {"cand": e3l, "B": st(B_L, MAIN)}
e3c = st(run(e3(1, "MF2"), MAIN, S_c2, 0.001), MAIN)
chk["cost2"] = {"cand": e3c, "B": st(B_c2, MAIN)}
vals3 = []
for kk in range(24, len(MAIN) - 24 + 1):
    Ss = dict(S)
    Ss["MFS"] = dict(zip(MAIN, np.roll(mfv, kk).tolist()))
    vals3.append(M.cagr(list(run(e3(1, "MFS"), MAIN, Ss).values())))
chk["time_p"] = pv(vals3, st(E3, MAIN)["cagr"])
chk["time_median"] = float(np.median(vals3))
chk["dropBest"] = drop_best_year(E3, B, MAIN)
chk["subperiods"] = {sn: st(E3, ms) for sn, ms in subs.items()}
chk["crises"] = [{"id": c["id"], "E3": M.cum([E3[t] for t in M.months(c["first"], c["last"])])} for c in segs]
chk["avgMF"] = sum(1 - D.w(t) for t in MAIN) / len(MAIN)
res["explore_E3_check"] = chk
res["explore_meta"] = {"silverWindows": sorted(silver_months), "firstJ": sorted(first_j)}

(HERE / "results.json").write_text(json.dumps(res, ensure_ascii=False, indent=1) + "\n")

# ---------------------------------------------------------------- 打印
f = lambda x: f"{x * 100:.2f}%"
print("主窗口", {n: (f(main[n]["cagr"]), f(main[n]["mdd"]), round(main[n]["sharpe"], 3)) for n in ["B", "H", "K1", "K2"]})
for n in CANDS:
    print(n, gates[n]["verdict"], gates[n]["failed"], gates[n]["basic"])
    print("  halves", {h: (f(v["dCagrB"]), f(v["cand"]["mdd"]), f(v["B"]["mdd"]), f(v["dCagrH"])) for h, v in gates[n]["halves"].items()})
    print("  late", f(gates[n]["late"]["cand"]["cagr"]), f(gates[n]["late"]["B"]["cagr"]), f(gates[n]["late"]["cand"]["mdd"]), f(gates[n]["late"]["B"]["mdd"]))
    print("  cost2", f(gates[n]["cost2"]["cand"]["cagr"]), f(gates[n]["cost2"]["B"]["cagr"]), f(gates[n]["cost2"]["cand"]["mdd"]))
    print("  placebo", gates[n]["placebo"])
    print("  dropBest", gates[n]["dropBest"])
print("K1 long", {k: (f(v["cagr"]), f(v["mdd"])) for k, v in gates["K1"]["long"].items() if "cagr" in v})
print("sub", {sn: {n: f(v["cagr"]) for n, v in d.items()} for sn, d in rep["subperiods"].items()})
print("etf", {k: (f(v["cagr"]), f(v["mdd"])) for k, v in rep["etf"].items() if isinstance(v, dict)})
for c in rep["crises"]:
    print(c["id"], {n: f(c[n]) for n in ["H", "B", "K1", "K2"]})
for c in rep["bulls"]:
    print(c["first"], c["last"], {n: f(c[n]) for n in ["H", "B", "K1", "K2"]})
for code, g in grid.items():
    print(code, g["label"], f(g["cand"]["cagr"]), f(g["cand"]["mdd"]), round(g["cand"]["sharpe"], 3), "dB", f(g["dCagrB"]), "dH", f(g["dCagrH"]),
          "h1", f(g["dCagrB_h1"]), "h2", f(g["dCagrB_h2"]), "p11", f(g["dCagrB_post2011"]))
print("E3 check", json.dumps({k: v for k, v in chk.items() if k != "note"}, ensure_ascii=False)[:1500])
print("h2 dd", {n: gates[n]["halves"]["h2"]["cand_dd"] for n in CANDS}, gates["K1"]["halves"]["h2"]["B_dd"])
print("tier", json.dumps({k: {c: (round(v["annMean"] * 100, 2) if isinstance(v, dict) and v["annMean"] is not None else v) for c, v in r.items()} for k, r in tier_tab.items()}, ensure_ascii=False))
