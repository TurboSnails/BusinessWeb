#!/usr/bin/env python3
"""L-081 主实现：按冻结 SPEC（d657149b）计算 C1、C2 与探索格子 → results.json（只含汇总统计，不写月度序列）。"""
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
L = C.load_legs()

MAIN = M.months("1973-02", "2023-10")
H1, H2 = M.months("1973-02", "1998-06"), M.months("1998-07", "2023-10")
assert len(MAIN) == 609 and len(H1) == 305 and len(H2) == 304
DRAG = {"MOM": 0.010, "PROF": 0.0035, "INV": 0.0035, "MLOW": 0.010, "PLOW": 0.0035}
LEGMAP = {"MOM": "M+", "PROF": "P+", "INV": "I+", "MLOW": "M-", "PLOW": "P-"}
COST = 0.0005


def sleeves(mult=1.0):
    s = {"MKT": D.MKT, "CASH": D.RF}
    for k, leg in LEGMAP.items():
        s[k] = {m: r - mult * DRAG[k] / 12 for m, r in L[leg].items()}
    return s


S1X = sleeves(1.0)
S2X = sleeves(2.0)

# ---------------------------------------------------------------- 股票部分构成
def fixed(mix):
    return lambda t: mix


def x5(t):
    c = 1.0
    for k in range(1, 25):
        c *= 1 + D.MKT[M.add_month(t, -k)]
    return {"MKT": 1.0} if c - 1 < 0 else {"MOM": 1.0}


def x6(t):
    d = [S1X["MOM"][M.add_month(t, -k)] - D.MKT[M.add_month(t, -k)] for k in range(1, 13)]
    te = float(np.std(d, ddof=1)) * math.sqrt(12)
    a = min(1.0, 0.04 / te)
    return {"MOM": a, "MKT": 1 - a}


MIX = {
    "B": fixed({"MKT": 1.0}),
    "C1": fixed({"MOM": 1.0}),
    "C2": fixed({"MOM": 0.5, "PROF": 0.5}),
    "X1": fixed({"PROF": 1.0}),
    "X2": fixed({"MOM": 1 / 3, "PROF": 1 / 3, "INV": 1 / 3}),
    "X3": fixed({"INV": 1.0}),
    "X4": fixed({"MKT": 0.5, "MOM": 0.5}),
    "X5": x5,
    "X6": x6,
    "X7": fixed({"MLOW": 0.5, "PLOW": 0.5}),
}


def sim(key, ms, lag=1, cost=COST, sl=S1X, equity=None):
    mix = MIX[key]

    def target(t):
        w = D.w(t, lag) if equity is None else equity(t)
        out = {}
        for k, f in mix(t).items():
            out[k] = out.get(k, 0.0) + w * f
        out["CASH"] = out.get("CASH", 0.0) + 1 - w
        return out

    return M.run_portfolio(ms, target, sl, cost=cost)


def dd_info(rs, ms):
    w, pk, pkm, best = 1.0, 1.0, None, (0.0, None, None)
    for r, m in zip(rs, ms):
        w *= 1 + r
        if w > pk:
            pk, pkm = w, m
        d = w / pk - 1
        if d < best[0]:
            best = (d, pkm, m)
    return {"mdd": best[0], "peak": best[1] or "start", "trough": best[2]}


def st(series, ms):
    s = M.stats(series, ms, D.RF)
    s.update(dd_info([series[t] for t in ms], ms))
    return s


def hold(ms):
    return {t: D.MKT[t] for t in ms}


# ---------------------------------------------------------------- 主窗口与门槛
res = {"study": "L-081", "spec": "d657149b", "nature": "进攻型确认（C1、C2）+ 探索 X1–X7；最高「历史未证伪」",
       "window": {"main": [MAIN[0], MAIN[-1], len(MAIN)], "H1": [H1[0], H1[-1]], "H2": [H2[0], H2[-1]]}}

ser = {k: sim(k, MAIN) for k in MIX}
ser["H"] = hold(MAIN)
main = {k: st(ser[k], MAIN) for k in ["C1", "C2", "B", "H"]}
res["main"] = main

# 复现核对：B 在 L-077 主窗口
l077 = json.loads((M.R / "strategy-optimize-2026-11-30/results.json").read_text())["main"]["B"]
ms77 = M.months("1987-01", "2026-05")
b77 = st(sim("B", ms77), ms77)
chk = max(abs(b77[k] - l077[k]) for k in ("cagr", "mdd", "vol", "sharpe"))
if chk > 1e-12:
    M.stop(f"B 与 L-077 不一致 {chk}")
res["reconcile"] = {"B_vs_L077_maxDiff": chk, "modules_vs_L061": D.extra["reconcile"]["maxDiff"]}


def boot_p(d, seed=20261130, reps=10000, block=12):
    d = np.asarray(d)
    n = len(d)
    rng = np.random.default_rng(seed)
    obs = d.mean()
    cnt = 0
    means = np.empty(reps)
    for b in range(reps):
        u = rng.random(n)
        s = rng.integers(0, n, n)
        new = u < 1 / block
        new[0] = True
        pos = np.arange(n)
        last = np.maximum.accumulate(np.where(new, pos, 0))
        idx = (s[last] + pos - last) % n
        means[b] = d[idx].mean()
    cnt = int(np.sum(means - obs >= obs))
    return (1 + cnt) / (reps + 1)


def yearly_drop_best(c, b, ms):
    years = sorted({t[:4] for t in ms})
    diff = {}
    for y in years:
        ym = [t for t in ms if t[:4] == y]
        diff[y] = sum(math.log(1 + c[t]) for t in ym) - sum(math.log(1 + b[t]) for t in ym)
    best = max(diff, key=diff.get)
    keep = [t for t in ms if t[:4] != best]
    return best, diff[best], M.cagr([c[t] for t in keep]) - M.cagr([b[t] for t in keep])


gates, raw_p = {}, {}
for k in ["C1", "C2"]:
    c, b = main[k], main["B"]
    g = []
    o1 = c["cagr"] - b["cagr"]
    g.append({"id": "O1", "label": "年化至少高 1 个百分点", "pass": o1 >= 0.010, "value": o1,
              "text": f"{c['cagr']*100:.2f}% 对 {b['cagr']*100:.2f}%，+{o1*100:.2f}"})
    o2 = c["mdd"] - b["mdd"]
    g.append({"id": "O2", "label": "回撤不深超过 3 个百分点", "pass": c["mdd"] >= b["mdd"] - 0.03, "value": o2,
              "text": f"{c['mdd']*100:.2f}% 对 {b['mdd']*100:.2f}%，差 {o2*100:+.2f}"})
    g.append({"id": "O3", "label": "夏普不低于现行", "pass": c["sharpe"] >= b["sharpe"], "value": c["sharpe"] - b["sharpe"],
              "text": f"{c['sharpe']:.3f} 对 {b['sharpe']:.3f}"})
    # R1 两半
    halves = []
    ok = True
    for nm, ms in (("H1", H1), ("H2", H2)):
        cs, bs = st(sim(k, ms), ms), st(sim("B", ms), ms)
        dc, dm = cs["cagr"] - bs["cagr"], cs["mdd"] - bs["mdd"]
        ok &= dc > 0 and cs["mdd"] >= bs["mdd"] - 0.06
        halves.append({"half": nm, "cagr": cs["cagr"], "cagrB": bs["cagr"], "mdd": cs["mdd"], "mddB": bs["mdd"],
                       "sharpe": cs["sharpe"], "sharpeB": bs["sharpe"], "dCagr": dc, "dMdd": dm})
    g.append({"id": "R1", "label": "前后两半都更高、回撤在 6 个百分点内", "pass": bool(ok), "halves": halves,
              "text": "；".join(f"{h['half']} 年化 {h['dCagr']*100:+.2f}、回撤差 {h['dMdd']*100:+.2f}" for h in halves)})
    # R2 晚一期
    LAGW = MAIN[1:]  # CLARIFY-1：档位 1973-01 起，t−2 档位最早供 1973-03
    cl, bl = st(sim(k, LAGW, lag=2), LAGW), st(sim("B", LAGW, lag=2), LAGW)
    ok = cl["cagr"] - bl["cagr"] >= 0.010 and cl["mdd"] >= bl["mdd"] - 0.03
    g.append({"id": "R2", "label": "档位晚一个月仍成立", "pass": bool(ok), "cagr": cl["cagr"], "cagrB": bl["cagr"], "mdd": cl["mdd"], "mddB": bl["mdd"],
              "text": f"{cl['cagr']*100:.2f}% 对 {bl['cagr']*100:.2f}%（+{(cl['cagr']-bl['cagr'])*100:.2f}），回撤差 {(cl['mdd']-bl['mdd'])*100:+.2f}"})
    # R3 自助法
    d = [ser[k][t] - ser["B"][t] for t in MAIN]
    raw_p[k] = boot_p(d)
    g.append({"id": "R3", "label": "增量不是运气（自助法，Holm ≤ 0.10）", "pass": None, "p": raw_p[k], "meanDiffAnn": float(np.mean(d) * 12)})
    # R4 去掉最好一年
    yb, yd, dc = yearly_drop_best(ser[k], ser["B"], MAIN)
    g.append({"id": "R4", "label": "去掉增量最大的一年仍更高", "pass": dc > 0, "year": yb, "yearLogDiff": yd, "dCagr": dc,
              "text": f"去掉 {yb} 年（当年多 {yd*100:.1f} 个对数百分点）后仍 {dc*100:+.2f}"})
    # R5 成本翻倍
    cc, bc = st(sim(k, MAIN, cost=0.001, sl=S2X), MAIN), st(sim("B", MAIN, cost=0.001, sl=S2X), MAIN)
    ok = cc["cagr"] - bc["cagr"] >= 0.010 and cc["mdd"] >= bc["mdd"] - 0.03
    g.append({"id": "R5", "label": "成本翻倍仍成立", "pass": bool(ok), "cagr": cc["cagr"], "cagrB": bc["cagr"], "mdd": cc["mdd"], "mddB": bc["mdd"],
              "text": f"{cc['cagr']*100:.2f}% 对 {bc['cagr']*100:.2f}%（+{(cc['cagr']-bc['cagr'])*100:.2f}），回撤差 {(cc['mdd']-bc['mdd'])*100:+.2f}"})
    gates[k] = g

# Holm
order = sorted(raw_p, key=raw_p.get)
adj, prev = {}, 0.0
for i, k in enumerate(order):
    a = min(1.0, max(prev, (len(order) - i) * raw_p[k]))
    adj[k], prev = a, a
for k in ["C1", "C2"]:
    r3 = next(x for x in gates[k] if x["id"] == "R3")
    r3["pHolm"] = adj[k]
    r3["pass"] = adj[k] <= 0.10
    r3["text"] = f"原始 p {raw_p[k]:.4f}，Holm {adj[k]:.4f}；月均增量年化 {r3['meanDiffAnn']*100:+.2f}"


def verdict(g):
    o = all(x["pass"] for x in g if x["id"].startswith("O"))
    r = all(x["pass"] for x in g if x["id"].startswith("R"))
    failed = [x["id"] for x in g if not x["pass"]]
    if not o:
        return "不通过", failed
    if not r:
        return "部分成立（历史）", failed
    return "历史未证伪", failed


res["gates"] = {}
for k in ["C1", "C2"]:
    v, f = verdict(gates[k])
    res["gates"][k] = {"verdict": v, "failed": f, "rows": gates[k]}

# ---------------------------------------------------------------- 报告项
def seg(ms):
    return {k: st(sim(k, ms) if k != "H" else hold(ms), ms) for k in ["C1", "C2", "B", "H"]}


res["segments"] = {
    "post2000": {"window": ["2000-01", "2023-10"], **seg(M.months("2000-01", "2023-10"))},
    "postPubMom": {"window": ["1993-04", "2023-10"], **seg(M.months("1993-04", "2023-10"))},
    "postPubProf": {"window": ["2013-05", "2023-10"], **seg(M.months("2013-05", "2023-10"))},
    "post2010": {"window": ["2010-01", "2023-10"], **seg(M.months("2010-01", "2023-10"))},
}


def cumul(series, ms):
    return M.cum([series[t] for t in ms])


legs_net = {"MOM": S1X["MOM"], "PROF": S1X["PROF"], "MKT": D.MKT}
crash = {}
for nm, (a, b) in {"y2009": ("2009-01", "2009-12"), "mar_may2009": ("2009-03", "2009-05")}.items():
    ms = M.months(a, b)
    crash[nm] = {k: cumul(ser[k], ms) for k in ["C1", "C2", "B", "H"]}
    crash[nm].update({f"leg_{k}": cumul(v, ms) for k, v in legs_net.items()})
crash["worst5"] = {}
for k in ["C1", "C2"]:
    d = sorted(((ser[k][t] - ser["B"][t], t) for t in MAIN))[:5]
    crash["worst5"][k] = [{"month": t, "diff": x, "tierShare": D.w(t)} for x, t in d]
crash["tier2009"] = {t: D.w(t) for t in M.months("2009-01", "2009-12")}
res["crash"] = crash

CRISES = {"1973-74": ("1973-02", "1974-09"), "1987": ("1987-08", "1987-11"), "2000-02": ("2000-09", "2002-09"),
          "2007-09": ("2007-11", "2009-02"), "2020": ("2020-01", "2020-03"), "2022": ("2022-01", "2022-09")}
res["crises"] = {nm: {k: cumul(ser[k], M.months(a, b)) for k in ["C1", "C2", "B", "H"]} for nm, (a, b) in CRISES.items()}

# 长历史：单腿对大盘（不带档位，腿扣内部成本，不扣套间成本）
def leg_stats(series, ms):
    return st(series, ms)


mix50 = {t: 0.5 * S1X["MOM"][t] + 0.5 * S1X["PROF"][t] for t in S1X["PROF"]}  # 每月调回 50/50，不计套间成本
res["longHistory"] = {
    "1927-2023": {"MOM": leg_stats(S1X["MOM"], M.months("1927-01", "2023-10")), "MKT": leg_stats(D.MKT, M.months("1927-01", "2023-10"))},
    "1927-1972": {"MOM": leg_stats(S1X["MOM"], M.months("1927-01", "1972-12")), "MKT": leg_stats(D.MKT, M.months("1927-01", "1972-12"))},
    "1963-2023": {k: leg_stats(v, M.months("1963-07", "2023-10")) for k, v in
                  {"MOM": S1X["MOM"], "PROF": S1X["PROF"], "MIX50": mix50, "MKT": D.MKT}.items()},
    "crash1932": {k: cumul(v, M.months("1932-07", "1932-08")) for k, v in {"MOM": S1X["MOM"], "MKT": D.MKT}.items()},
}

# ---------------------------------------------------------------- ETF 对照（描述）
etf = {s: C.etf_monthly(s)[0] for s in ["MTUM", "QUAL", "SPY"]}
EW = M.months("2013-08", "2026-09")
ES = {"SPY": etf["SPY"], "MTUM": etf["MTUM"], "QUAL": etf["QUAL"], "CASH": D.RF}
ETF_MIX = {"B_etf": {"SPY": 1.0}, "C1_etf": {"MTUM": 1.0}, "C2_etf": {"MTUM": 0.5, "QUAL": 0.5}}


def sim_etf(key, ms):
    mix = ETF_MIX[key]

    def target(t):
        w = D.w(t)
        o = {k: w * f for k, f in mix.items()}
        o["CASH"] = 1 - w
        return o

    return M.run_portfolio(ms, target, ES)


etf_res = {"window": [EW[0], EW[-1], len(EW)]}
for key in ETF_MIX:
    etf_res[key] = st(sim_etf(key, EW), EW)
for s in ["SPY", "MTUM", "QUAL"]:
    etf_res[f"hold_{s}"] = st(etf[s], EW)
OV = M.months("2013-08", "2023-10")
ov = {}
for key, kfk in (("B_etf", "B"), ("C1_etf", "C1"), ("C2_etf", "C2")):
    ov[key] = st(sim_etf(key, OV), OV)
    ov[kfk] = st(sim(kfk, OV), OV)
for a, b in (("MOM", "MTUM"), ("PROF", "QUAL"), ("MKT", "SPY")):
    x = np.array([S1X[a][t] for t in OV])
    y = np.array([etf[b][t] for t in OV])
    ov[f"{a}_vs_{b}"] = {"corr": float(np.corrcoef(x, y)[0, 1]), "cagrKF": M.cagr(list(x)), "cagrETF": M.cagr(list(y)),
                         "dCagr": M.cagr(list(x)) - M.cagr(list(y))}
etf_res["overlap"] = {"window": [OV[0], OV[-1], len(OV)], **ov}
LK = M.months("2023-11", "2026-09")
etf_res["after2023"] = {"window": [LK[0], LK[-1], len(LK)], **{key: st(sim_etf(key, LK), LK) for key in ETF_MIX},
                        **{f"hold_{s}": st(etf[s], LK) for s in ["SPY", "MTUM", "QUAL"]}}
res["etf"] = etf_res

# ---------------------------------------------------------------- 探索
LABEL = {"X1": "股票部分全放盈利（Big-Robust）", "X2": "动量 / 盈利 / 保守投资各三分之一", "X3": "股票部分全放保守投资",
         "X4": "一半宽基 + 一半动量", "X5": "动量崩溃开关（过去 24 个月大盘为负改回宽基）", "X6": "按跟踪误差缩放动量超配",
         "X7": "反向腿安慰剂（动量输家 + 低盈利）"}
explore = []
bh = {nm: st(sim("B", ms), ms) for nm, ms in (("H1", H1), ("H2", H2))}
b10 = st(sim("B", M.months("2010-01", "2023-10")), M.months("2010-01", "2023-10"))
for k in ["X1", "X2", "X3", "X4", "X5", "X6", "X7"]:
    s = st(ser[k], MAIN)
    h1, h2 = st(sim(k, H1), H1), st(sim(k, H2), H2)
    p10 = st(sim(k, M.months("2010-01", "2023-10")), M.months("2010-01", "2023-10"))
    explore.append({"id": k, "label": LABEL[k], "cagr": s["cagr"], "mdd": s["mdd"], "sharpe": s["sharpe"],
                    "dB": s["cagr"] - main["B"]["cagr"], "dMdd": s["mdd"] - main["B"]["mdd"],
                    "dH1": h1["cagr"] - bh["H1"]["cagr"], "dH2": h2["cagr"] - bh["H2"]["cagr"],
                    "post2010dB": p10["cagr"] - b10["cagr"]})
res["explore"] = explore
res["x5_months_market"] = sum(1 for t in MAIN if "MKT" in x5(t))
res["x6_avg_a"] = float(np.mean([x6(t)["MOM"] for t in MAIN]))

(HERE / "results.json").write_text(json.dumps(res, indent=1, ensure_ascii=False) + "\n")
summary = {k: {"cagr": round(main[k]["cagr"] * 100, 3), "mdd": round(main[k]["mdd"] * 100, 3), "sharpe": round(main[k]["sharpe"], 3)} for k in main}
print(json.dumps({"main": summary, "verdict": {k: res["gates"][k]["verdict"] for k in res["gates"]},
                  "failed": {k: res["gates"][k]["failed"] for k in res["gates"]}}, ensure_ascii=False, indent=1))
