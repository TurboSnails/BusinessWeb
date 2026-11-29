#!/usr/bin/env python3
"""L-078 主实现：按 SPEC.md（冻结提交 76c585a7）计算 R1、R2 的门槛、报告项与探索网格。

用法：research-py/.venv/bin/python -I docs/research/strategy-optimize-r2-2026-11-30/run.py
输出：同目录 results.json（只含汇总统计，不含月度序列——AQR 条款）。
"""
import json
import math
import sys
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import numpy as np  # noqa: E402

import r2common as C  # noqa: E402

M = C.M
D, X = C.load()
MKT, RF, S = D.MKT, D.RF, D.sleeves
H = MKT
MAIN = M.months("1987-01", M.MF_END)
H1, H2 = M.months("1987-01", "2006-09"), M.months("2006-10", M.MF_END)
LONG = M.months("1973-02", M.END)
COST = 0.0005
SHARE = M.SHARE


# ---------------------------------------------------------------- 权重构造
def refill_set(sig, lo=1, hi=6, cont=True, lag_t=1, ms=None):
    """SPEC 第 2 节：收益月 t 在某信号月 s 的 s+lo … s+hi 内，且（续持）T(t−lag_t) 为真。"""
    win = C.window_set(sig, lo, hi)
    ms = ms or LONG
    return {t: True for t in ms if t in win and (not cont or X["T"][M.add_month(t, -lag_t)])}


def tier_x6(t, lag=1):
    m = M.add_month(t, -lag)
    rg = X["regime"][m]
    return SHARE[rg] if rg in ("offense", "lean-offense") else SHARE[D.TIER[m]]


def quiet(t, lag=1):
    m = M.add_month(t, -lag)
    return (not X["trendUp"][m]) and X["cracks"][m] <= 2


def make(refill=None, amt="full", mf=None, lag=1, tierfn=None, q=False, mfkey="MF"):
    """通用目标权重：股票 e、管理期货 s、其余现金。"""
    refill = refill or {}

    def f(t):
        w = tierfn(t, lag) if tierfn else D.w(t, lag)
        if q and quiet(t, lag):
            w = min(w, 0.30)
        e = w
        if t in refill:
            e = 1.0 if amt == "full" else w + 0.5 * (1 - w)
        if mf is None:
            s = 0.0
        elif mf == "min15":
            s = min(0.15, 1 - e)
        elif mf == "all":
            s = 1 - e
        elif mf == "half":
            s = 0.5 * (1 - e)
        else:
            raise ValueError(mf)
        out = {"MKT": e, "CASH": 1 - e - s}
        if s:
            out[mfkey] = s
        return out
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


def cum(series, ms):
    return M.cum([series[t] for t in ms])


# ---------------------------------------------------------------- 候选与基准
RF1 = refill_set(X["S"])
B = run(make(), MAIN)
E1 = run(make(mf="min15"), MAIN)
R1 = run(make(RF1), MAIN)
R2 = run(make(RF1, mf="min15"), MAIN)
CANDS = {"R1": R1, "R2": R2}
B_LONG, R1_LONG = run(make(), LONG), run(make(RF1), LONG)

res = {"study": "L-078", "spec": "docs/research/strategy-optimize-r2-2026-11-30/SPEC.md（冻结 76c585a7）",
       "nature": "历史检验（美国 1973–2026、L-074 信号与管理期货均已反复使用），最高只能判「历史未证伪」",
       "attribution": "数据：AQR Capital Management, LLC.（TSMOM 因子）；Kenneth R. French Data Library；FRED（VIX、标普日收盘）",
       "note": "只含汇总统计，不含任何月度序列或净值（AQR 条款）",
       "reconcile": {"s1_rebuild_maxdiff": D.extra["s1_rebuild_maxdiff"], "l061_maxdiff": D.extra["reconcile"]["maxDiff"],
                     "signalS_matches_L074": True, "signalS_months": len(X["S"])},
       "windows": {"main": [MAIN[0], MAIN[-1], len(MAIN)], "h1": [H1[0], H1[-1], len(H1)], "h2": [H2[0], H2[-1], len(H2)],
                   "long": [LONG[0], LONG[-1], len(LONG)]},
       "refill": {"mainMonths": sum(1 for t in MAIN if t in RF1), "longMonths": sum(1 for t in LONG if t in RF1),
                  "mainRuns": [[r[0], r[-1], len(r)] for r in C.runs(set(RF1), MAIN)],
                  "longRuns": [[r[0], r[-1], len(r)] for r in C.runs(set(RF1), LONG)],
                  "avgEquityMain": {n: float(np.mean([f(t)["MKT"] for t in MAIN])) for n, f in
                                    (("B", make()), ("R1", make(RF1)), ("R2", make(RF1, mf="min15")))},
                  "avgMFMain": {n: float(np.mean([f(t).get("MF", 0.0) for t in MAIN])) for n, f in
                                (("E1", make(mf="min15")), ("R2", make(RF1, mf="min15")))}}}

# 复现核对（SPEC 第 5 节）
l077 = json.loads((M.R / "strategy-optimize-2026-11-30/results.json").read_text())["main"]
sb, sh = st(B, MAIN), st(H, MAIN)
dB = max(abs(sb[k] - l077["B"][k]) for k in ("cagr", "mdd", "sharpe", "vol"))
dH = max(abs(sh[k] - l077["H"][k]) for k in ("cagr", "mdd", "sharpe", "vol"))
if dB > 1e-12 or dH > 1e-12:
    M.stop(f"B / H 与 L-077 不一致 {dB} {dH}")
e1_0 = st(run(make(mf="min15"), MAIN, S, 0.0), MAIN)
l055 = json.loads((M.R / "managed-futures-2026-11-28/results.json").read_text())["E1_report"]["cand"]
if abs(e1_0["cagr"] - l055["cagr"]) > 1e-6 or abs(e1_0["mdd"] - l055["mdd"]) > 1e-6:
    M.stop(f"E1 与 L-055 不一致 {e1_0} {l055}")
res["reconcile"].update({"B_vs_L077": dB, "H_vs_L077": dH, "E1_noCost": [e1_0["cagr"], e1_0["mdd"]],
                         "E1_L055": [l055["cagr"], l055["mdd"]]})


# ---------------------------------------------------------------- 门槛
def gate_basic(k, b, ms):
    sk, sb_, sh_ = st(k, ms), st(b, ms), st(H, ms)
    return sk, sb_, sh_, {"G1": sk["cagr"] > sb_["cagr"] and sk["cagr"] > sh_["cagr"] and sk["mdd"] > sh_["mdd"],
                          "G2": sk["mdd"] >= sb_["mdd"] - 0.01}


main = {"B": st(B, MAIN), "H": st(H, MAIN), "E1": st(E1, MAIN), "B_dd": dd_dates(B, MAIN), "H_dd": dd_dates(H, MAIN),
        "E1_dd": dd_dates(E1, MAIN)}
gates = {}
for name, k in CANDS.items():
    sk, _, _, g = gate_basic(k, B, MAIN)
    main[name] = sk
    main[name + "_dd"] = dd_dates(k, MAIN)
    halves, ok3 = {}, True
    for hn, hm in (("h1", H1), ("h2", H2)):
        a, b_, h_, e_ = st(k, hm), st(B, hm), st(H, hm), st(E1, hm)
        halves[hn] = {"cand": a, "B": b_, "H": h_, "E1": e_, "dCagrB": a["cagr"] - b_["cagr"], "dCagrH": a["cagr"] - h_["cagr"],
                      "dCagrE1": a["cagr"] - e_["cagr"], "cand_dd": dd_dates(k, hm), "B_dd": dd_dates(B, hm)}
        ok3 &= a["cagr"] > b_["cagr"] and a["mdd"] >= b_["mdd"] - 0.01
    g["G3"] = ok3
    gates[name] = {"basic": g, "halves": halves}

# G4 晚一个月
RF1_L = refill_set(X["S"], 2, 7, True, lag_t=2)
B_L = run(make(lag=2), MAIN)
late = {"R1": run(make(RF1_L, lag=2), MAIN), "R2": run(make(RF1_L, mf="min15", lag=2), MAIN)}
for name, k in late.items():
    sk, sb_, sh_, g = gate_basic(k, B_L, MAIN)
    gates[name]["late"] = {"cand": sk, "B": sb_, "H": sh_, "cand_dd": dd_dates(k, MAIN), "B_dd": dd_dates(B_L, MAIN)}
    gates[name]["basic"]["G4"] = g["G1"] and g["G2"]

# G5 时点安慰剂：信号指示序列循环平移
DOM = M.months("1986-07", "2026-04")
ind = np.array([m in set(X["S"]) for m in DOM])
act = {n: st(CANDS[n], MAIN)["cagr"] for n in CANDS}
shift = {"R1": [], "R2": []}
taus = list(range(12, len(DOM) - 12 + 1))
for tau in taus:
    sig = [m for m, on in zip(DOM, np.roll(ind, tau)) if on]
    rf = refill_set(sig, ms=MAIN)
    shift["R1"].append(M.cagr(list(run(make(rf), MAIN).values())))
    shift["R2"].append(M.cagr(list(run(make(rf, mf="min15"), MAIN).values())))
pv = lambda arr, a: (1 + sum(1 for x in arr if x >= a - 1e-15)) / (1 + len(arr))
p = {n: pv(shift[n], act[n]) for n in CANDS}
order = sorted(p.items(), key=lambda x: x[1])
holm, acc = {}, 0.0
for i, (n, pp) in enumerate(order):
    acc = max(acc, min(1.0, pp * (2 - i)))
    holm[n] = acc
for n in CANDS:
    gates[n]["placebo"] = {"p": p[n], "holm": holm[n], "shifts": len(taus), "actual": act[n],
                           "median": float(np.median(shift[n])), "p90": float(np.percentile(shift[n], 90)),
                           "B": main["B"]["cagr"]}
    gates[n]["basic"]["G5"] = holm[n] <= 0.10


# G6 去掉最好一年 / 最好一段
def drop_months(k, b, ms, drop):
    rest = [t for t in ms if t not in drop]
    a, b_, h_ = M.cagr([k[t] for t in rest]), M.cagr([b[t] for t in rest]), M.cagr([H[t] for t in rest])
    return a, b_, h_


def drop_best_year(k, b, ms):
    yrs = {}
    for t in ms:
        yrs.setdefault(t[:4], []).append(t)
    diff = {y: math.log(1 + cum(k, v)) - math.log(1 + cum(b, v)) for y, v in yrs.items()}
    best = max(diff, key=diff.get)
    a, b_, h_ = drop_months(k, b, ms, set(yrs[best]))
    top3 = sorted(diff.items(), key=lambda x: -x[1])[:3]
    return {"year": best, "logDiff": diff[best], "cand": a, "B": b_, "H": h_, "pass": a > b_ and a > h_,
            "top3": [[y, v] for y, v in top3], "yearsWon": sum(1 for v in diff.values() if v > 1e-12),
            "yearsLost": sum(1 for v in diff.values() if v < -1e-12), "years": len(diff)}


def drop_best_window(k, b, ms, refill):
    rr = C.runs(set(refill), ms)
    contrib = [(r, sum(math.log(1 + k[t]) - math.log(1 + b[t]) for t in r)) for r in rr]
    best, val = max(contrib, key=lambda x: x[1])
    a, b_, h_ = drop_months(k, b, ms, set(best))
    return {"window": [best[0], best[-1], len(best)], "logDiff": val, "cand": a, "B": b_, "H": h_, "pass": a > b_ and a > h_}


for n, k in CANDS.items():
    dy, dw = drop_best_year(k, B, MAIN), drop_best_window(k, B, MAIN, RF1)
    gates[n]["dropBestYear"], gates[n]["dropBestWindow"] = dy, dw
    gates[n]["basic"]["G6"] = dy["pass"] and dw["pass"]

# G7 成本翻倍
S_c2 = dict(S)
S_c2["MF2"] = M.build_mf(D.extra["tsmom"], RF, fee=0.03)
B_c2 = run(make(), MAIN, S_c2, 0.001)
c2 = {"R1": run(make(RF1), MAIN, S_c2, 0.001), "R2": run(make(RF1, mf="min15", mfkey="MF2"), MAIN, S_c2, 0.001)}
for n, k in c2.items():
    sk, sb_, sh_, g = gate_basic(k, B_c2, MAIN)
    gates[n]["cost2"] = {"cand": sk, "B": sb_, "H": sh_}
    gates[n]["basic"]["G7"] = g["G1"] and g["G2"]

# G8 长窗口（R1）
sk, sb_, sh_ = st(R1_LONG, LONG), st(B_LONG, LONG), st(H, LONG)
gates["R1"]["long"] = {"cand": sk, "B": sb_, "H": sh_, "cand_dd": dd_dates(R1_LONG, LONG), "B_dd": dd_dates(B_LONG, LONG),
                       "H_dd": dd_dates(H, LONG)}
gates["R1"]["basic"]["G8"] = sk["cagr"] > sb_["cagr"] and sk["cagr"] > sh_["cagr"] and sk["mdd"] >= sb_["mdd"] - 0.01

# G9 回补增量（R2 对 E1）
g9 = {"main": main["R2"]["cagr"] - main["E1"]["cagr"],
      "h1": gates["R2"]["halves"]["h1"]["dCagrE1"], "h2": gates["R2"]["halves"]["h2"]["dCagrE1"]}
gates["R2"]["vsE1"] = g9
gates["R2"]["basic"]["G9"] = all(v > 0 for v in g9.values())

for n in CANDS:
    g = gates[n]["basic"]
    need = ["G1", "G2", "G3", "G4", "G5", "G6", "G7"] + (["G8"] if n == "R1" else ["G9"])
    failed = [x for x in need if not g[x]]
    v = "历史未证伪" if not failed else ("部分成立（历史）" if g["G1"] and g["G2"] else "不通过")
    gates[n]["failed"], gates[n]["verdict"] = failed, v
res["main"], res["gates"] = main, gates

# ---------------------------------------------------------------- 报告项
rep = {}
SER = (("H", H), ("B", B), ("E1", E1), ("R1", R1), ("R2", R2))
subs = {"pre2010": M.months("1987-01", "2009-12"), "post2010": M.months("2010-01", M.MF_END),
        "post2011": M.months("2011-01", M.MF_END)}
rep["subperiods"] = {sn: {n: {**st(s_, ms), "dd": dd_dates(s_, ms)} for n, s_ in SER} for sn, ms in subs.items()}

# 谷底后第一年
TROUGHS = ["1974-09", "1982-07", "1987-11", "1990-10", "1998-08", "2002-09", "2009-02", "2020-03", "2022-09"]
bottoms = []
for tr in TROUGHS:
    ms = M.months(M.add_month(tr, 1), M.add_month(tr, 12))
    row = {"trough": tr, "from": ms[0], "to": ms[-1], "H": cum(H, ms)}
    if ms[0] >= MAIN[0]:
        row.update({"B": cum(B, ms), "R1": cum(R1, ms), "R2": cum(R2, ms), "E1": cum(E1, ms)})
    else:
        row.update({"B": cum(B_LONG, ms), "R1": cum(R1_LONG, ms), "R2": None, "E1": None, "longWindow": True})
    row["refillMonths"] = sum(1 for t in ms if t in RF1)
    row["avgW"] = float(np.mean([D.w(t) for t in ms]))
    bottoms.append(row)
rep["bottoms"] = bottoms

# 2002 年假底
X1_set = refill_set(X["S"], cont=False)
X1 = run(make(X1_set), MAIN)
fb = M.months("2002-04", "2002-10")
ep = M.months("2000-01", "2003-06")
rep["fakeBottom2002"] = {"window": [fb[0], fb[-1]],
                         "cum": {n: cum(s_, fb) for n, s_ in SER + (("X1", X1),)},
                         "episodeDD": {n: dd_dates(s_, ep) for n, s_ in SER + (("X1", X1),)},
                         "refillMonthsR1": [t for t in fb if t in RF1], "refillMonthsX1": [t for t in fb if t in X1_set]}

# 逐个回补段
wins = []
for r in C.runs(set(RF1), LONG):
    inmain = r[0] >= MAIN[0] and r[-1] <= MAIN[-1]
    b_ = B if inmain else B_LONG
    r1 = R1 if inmain else R1_LONG
    row = {"from": r[0], "to": r[-1], "n": len(r), "wBefore": D.w(r[0]), "avgAdd": float(np.mean([1 - D.w(t) for t in r])),
           "H": cum(H, r), "R1vsB": (1 + cum(r1, r)) / (1 + cum(b_, r)) - 1}
    if inmain:
        row["R2vsE1"] = (1 + cum(R2, r)) / (1 + cum(E1, r)) - 1
    wins.append(row)
rep["windows"] = wins
rep["windowWins"] = {"R1": sum(1 for w in wins if w["R1vsB"] > 0), "n": len(wins)}

# 危机段与牛段
l061 = json.loads(M.P["l061"].read_text())
segs = [c for c in l061["crisis_table"] if c["first"] >= "1987-01" and c["last"] <= M.MF_END]
rep["crises"] = [{"id": c["id"], "first": c["first"], "last": c["last"],
                  **{n: cum(s_, M.months(c["first"], c["last"])) for n, s_ in SER}} for c in segs]
diag77 = json.loads((M.R / "strategy-optimize-2026-11-30/diag.json").read_text())
bulls = [s for s in diag77["segments"] if s["kind"] == "bull" and s["first"] >= "1987-01" and s["last"] <= M.MF_END]
rep["bulls"] = [{"first": s["first"], "last": s["last"], **{n: cum(s_, M.months(s["first"], s["last"])) for n, s_ in SER}}
                for s in bulls]
rep["bulls"].append({"first": "2022-10", "last": M.MF_END, "partial": True,
                     **{n: cum(s_, M.months("2022-10", M.MF_END)) for n, s_ in SER}})
yrs = {}
for t in MAIN:
    yrs.setdefault(t[:4], []).append(t)
rep["years"] = [{"year": y, **{n: cum(s_, v) for n, s_ in SER}} for y, v in yrs.items()]
res["report"] = rep

# ---------------------------------------------------------------- 探索网格（SPEC 第 6 节）
EXP = {
    "X1": ("照字面回补（6 个月，不看续持）", make(X1_set)),
    "X2a": ("回补 3 个月（带续持）", make(refill_set(X["S"], 1, 3))),
    "X2b": ("回补 12 个月（带续持）", make(refill_set(X["S"], 1, 12))),
    "X3a": ("信号去掉站回均线，续持仍看均线", make(refill_set(X["PDF"]))),
    "X3b": ("信号去掉站回均线，也不看续持", make(refill_set(X["PDF"], cont=False))),
    "X4": ("部分回补：补一半现金", make(RF1, amt="half")),
    "X5a": ("回补 + 剩余全部放管理期货", make(RF1, mf="all")),
    "X5b": ("回补 + 剩余一半放管理期货", make(RF1, mf="half")),
    "X6a": ("只在宏观偏防守时让趋势降仓", make(tierfn=tier_x6)),
    "X6b": ("X6a + 回补", make(RF1, tierfn=tier_x6)),
    "X7a": ("安静破位才降到 30%", make(q=True)),
    "X7b": ("X7a + 回补", make(RF1, q=True)),
    "X8": ("金银比双高 + 消退 + 站回均线后回补", make(refill_set(X["X5"], 2, 7))),
    "X9": ("全部叠加：R2 + X6a + X7a", make(RF1, mf="min15", tierfn=tier_x6, q=True)),
    "E3": ("参照：L-077 E3 现金部分全部放管理期货", make(mf="all")),
}
sb_main, sh_main = main["B"], main["H"]
post = subs["post2010"]
exp = {}
for code, (label, f) in EXP.items():
    r = run(f, MAIN)
    s_ = st(r, MAIN)
    hh = [st(r, hm)["cagr"] - st(B, hm)["cagr"] for hm in (H1, H2)]
    exp[code] = {"label": label, **s_, "dd": dd_dates(r, MAIN), "dB": s_["cagr"] - sb_main["cagr"], "dH": s_["cagr"] - sh_main["cagr"],
                 "ddDiff": s_["mdd"] - sb_main["mdd"], "h1dB": hh[0], "h2dB": hh[1],
                 "post2010dB": st(r, post)["cagr"] - st(B, post)["cagr"], "post2010": st(r, post)["cagr"],
                 "avgEquity": float(np.mean([f(t)["MKT"] for t in MAIN])),
                 "meetsGoal": s_["cagr"] > sh_main["cagr"] and s_["mdd"] > sh_main["mdd"],
                 "within1": s_["mdd"] >= sb_main["mdd"] - 0.01,
                 "fake2002": cum(r, fb), "bottomsMain": {b["trough"]: cum(r, M.months(b["from"], b["to"])) for b in bottoms if not b.get("longWindow")}}
res["explore"] = exp

# ---------------------------------------------------------------- 事后补充（看过结果后加，只报告，不参与判定）
R2_lit = run(make(X1_set, mf="min15"), MAIN)
res["postHoc"] = {"note": "看过结果后加的补充核对，只报告，不参与判定",
                  "R2_literal": {"label": "R2 去掉续持（照字面回补 + 管理期货补位）", **st(R2_lit, MAIN), "dd": dd_dates(R2_lit, MAIN)},
                  "marginsPp": {"R1_G2": (main["R1"]["mdd"] - main["B"]["mdd"] + 0.01) * 100,
                                "R2_G2": (main["R2"]["mdd"] - main["B"]["mdd"] + 0.01) * 100,
                                "R2_G4": (gates["R2"]["late"]["cand"]["mdd"] - gates["R2"]["late"]["B"]["mdd"] + 0.01) * 100,
                                "R2_G7": (gates["R2"]["cost2"]["cand"]["mdd"] - gates["R2"]["cost2"]["B"]["mdd"] + 0.01) * 100,
                                "R2_G9_h1": g9["h1"] * 100}}

(HERE / "results.json").write_text(json.dumps(res, ensure_ascii=False, indent=1))
out = {n: {"cagr": round(main[n]["cagr"] * 100, 3), "mdd": round(main[n]["mdd"] * 100, 2), "sh": round(main[n]["sharpe"], 3)} for n in ("B", "H", "E1", "R1", "R2")}
print(json.dumps(out, ensure_ascii=False))
for n in CANDS:
    print(n, gates[n]["verdict"], gates[n]["failed"], json.dumps(gates[n]["basic"]))
for c, e in exp.items():
    print(c, e["label"], f"{e['cagr']*100:.2f} {e['mdd']*100:.2f} dB {e['dB']*100:+.2f} dH {e['dH']*100:+.2f} dd {e['ddDiff']*100:+.2f} post10 {e['post2010dB']*100:+.2f}")
