#!/usr/bin/env python3
"""L-115 主实现：按 SPEC.md 计算 C1（综合分缓冲带）对现行 v2.2 的门槛、报告项与探索网格 → results.json。

用法：research-py/.venv/bin/python -I docs/research/tier-buffer-2026-12-01/run.py
"""
from __future__ import annotations

import json
import random
import statistics
import sys
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parents[0] / "strategy-optimize-2026-11-30"))
import common as C  # noqa: E402
from modules import run_portfolio, cagr, mdd, stats  # noqa: E402

C.check_sha()
MKT, RF, FRAMES = C.load()
C.verify_production(FRAMES)
COST = 0.0005
SLEEVES = {"MKT": MKT, "CASH": RF}
MS = C.months(*C.MAIN)
SIG = sorted(FRAMES)
YEARS = len(MS) / 12
PATHS = C.tier_paths(FRAMES, C.DELTA)
SH = [C.SHARE[t] for t in C.TIER_IDS]


# ---------------------------------------------------------------- 信号月 → 股票比例
def eq_from_idx(idx_by_sig):
    return {d: (None if i is None else SH[i]) for d, i in idx_by_sig.items()}


def sig_weight(eq, t, lag=1):
    s = C.add_month(t, -lag)
    if s not in eq:  # CLARIFY-1：晚一期时 1973-02 没有 1972-12 档位，所有规则同样改用 1973-01（L-079 CLARIFY-1 同写法）
        s = C.add_month(t, -1)
    v = eq[s]
    if v is None:
        C.stop(f"{s} 档位缺失")
    return v


def portfolio(eq, lag=1, cost=COST, scale=1.0):
    return run_portfolio(MS, lambda t: _w(min(1.0, scale * sig_weight(eq, t, lag))), SLEEVES, cost)


def _w(e):
    return {"MKT": e, "CASH": 1 - e}


def target_path(eq, lag=1):
    return [sig_weight(eq, t, lag) for t in MS]


EQ_B = eq_from_idx({d: PATHS[d]["B"] for d in SIG})
EQ_C1 = eq_from_idx({d: PATHS[d]["C1"] for d in SIG})
H = {t: MKT[t] for t in MS}


# ---------------------------------------------------------------- 统计工具
def sub(series, win):
    ms = C.months(*win)
    return ms


def dd_info(series, ms):
    w, pk, pkm, dd, best = 1.0, 1.0, None, 0.0, (None, None)
    for t in ms:
        w *= 1 + series[t]
        if w > pk:
            pk, pkm = w, t
        if w / pk - 1 < dd:
            dd, best = w / pk - 1, (pkm, t)
    return {"mdd": dd, "peak": best[0], "trough": best[1]}


def path_stats(path):
    """path：逐收益月目标股票比例（年数按 path 的月数算）。"""
    years = len(path) / 12
    to = sum(abs(path[i] - path[i - 1]) for i in range(1, len(path)))
    sw = sum(1 for i in range(1, len(path)) if abs(path[i] - path[i - 1]) > 1e-12)
    aba = sum(1 for i in range(2, len(path))
              if abs(path[i - 1] - path[i - 2]) > 1e-12 and abs(path[i] - path[i - 2]) < 1e-12)
    return {"turnoverPerYear": to / years, "switchesPerYear": sw / years, "aba": aba,
            "avgEquity": sum(path) / len(path)}


def summary(series, ms=MS):
    s = stats(series, ms, RF)
    s.update({k: v for k, v in dd_info(series, ms).items() if k != "mdd"})
    return s


SEGS = C.crisis_segments(H, MS)


def seg_losses(series):
    V, cur = {}, 1.0
    for t in MS:
        cur *= 1 + series[t]
        V[t] = cur
    out = []
    for p, q in SEGS:
        vp = 1.0 if p is None else V[p]
        out.append(V[q] / vp - 1)
    return out


def CL(series):
    return sum(seg_losses(series))


# ---------------------------------------------------------------- 主计算
B = portfolio(EQ_B)
C1 = portfolio(EQ_C1)
B0, C10 = portfolio(EQ_B, cost=0.0), portfolio(EQ_C1, cost=0.0)
pB, pC = target_path(EQ_B), target_path(EQ_C1)
k = (sum(pC) / len(pC)) / (sum(pB) / len(pB))
K1 = portfolio(EQ_B, scale=k)

ref = json.loads((HERE.parents[0] / "strategy-optimize-r2-2026-11-30/results.json").read_text())["gates"]["R1"]["long"]
sB, sH = stats(B, MS, RF), stats(H, MS, RF)
bdiff = max(abs(sB[x] - ref["B"][x]) for x in ("cagr", "mdd", "vol", "sharpe"))
hdiff = max(abs(sH[x] - ref["H"][x]) for x in ("cagr", "mdd", "vol", "sharpe"))
if bdiff > 1e-9 or hdiff > 1e-9:
    C.stop(f"B / H 与 L-078 长窗口不一致：{bdiff} / {hdiff}")

full = {"B": summary(B), "C1": summary(C1), "H": summary(H), "K1": summary(K1)}
for name, path in (("B", pB), ("C1", pC)):
    full[name].update(path_stats(path))
full["B"]["costBpPerYear"] = (cagr([B0[t] for t in MS]) - sB["cagr"]) * 1e4
full["C1"]["costBpPerYear"] = (cagr([C10[t] for t in MS]) - full["C1"]["cagr"]) * 1e4
full["K1"]["k"] = k
diff_months = sum(1 for d in SIG if PATHS[d]["B"] != PATHS[d]["C1"])


def window_row(win):
    ms = C.months(*win)
    b, c = stats(B, ms, RF), stats(C1, ms, RF)
    i0 = MS.index(ms[0])
    pb, pc = pB[i0:i0 + len(ms)], pC[i0:i0 + len(ms)]
    return {"window": list(win), "B": b, "C1": c, "H": stats(H, ms, RF),
            "dCagr": c["cagr"] - b["cagr"], "dMdd": c["mdd"] - b["mdd"], "dSharpe": c["sharpe"] - b["sharpe"],
            "switchesB": path_stats(pb)["switchesPerYear"], "switchesC1": path_stats(pc)["switchesPerYear"]}


win = {name: window_row(w) for name, w in
       (("h1", C.HALF1), ("h2", C.HALF2), ("r2015", C.RECENT), ("r2020", C.R2020), ("r2023", C.R2023))}

# R2 晚一期
B_l2, C1_l2 = portfolio(EQ_B, lag=2), portfolio(EQ_C1, lag=2)
sBl, sCl = stats(B_l2, MS, RF), stats(C1_l2, MS, RF)
# R5 成本翻倍
B_c2, C1_c2 = portfolio(EQ_B, cost=0.001), portfolio(EQ_C1, cost=0.001)
sBc, sCc = stats(B_c2, MS, RF), stats(C1_c2, MS, RF)

# R4 去掉最好一段
lB, lC = seg_losses(B), seg_losses(C1)
seg_rows = [{"peak": p, "trough": q, "H": h, "B": b, "C1": c}
            for (p, q), h, b, c in zip(SEGS, seg_losses(H), lB, lC)]
best_i = max(range(len(SEGS)), key=lambda i: lC[i] - lB[i])
p_, q_ = SEGS[best_i]
drop = set(C.months(C.add_month(p_, 1) if p_ else MS[0], q_))
ms4 = [t for t in MS if t not in drop]
r4 = {"segment": [p_, q_], "dMdd": mdd([C1[t] for t in ms4]) - mdd([B[t] for t in ms4])}

# R3 随机推迟安慰剂
raw = [PATHS[d]["raw"] for d in SIG]
buf = [PATHS[d]["buf"] for d in SIG]
runs, i = [], 0
while i < len(SIG):
    if raw[i] is not None and buf[i] is not None and raw[i] != buf[i]:
        j = i
        while j < len(SIG) and raw[j] is not None and buf[j] is not None and raw[j] != buf[j]:
            j += 1
        runs.append((i, j - i))
        i = j
    else:
        i += 1
events = [i for i in range(1, len(SIG)) if raw[i] is not None and raw[i - 1] is not None and raw[i] != raw[i - 1]]
run_starts_are_events = all(s in set(events) for s, _ in runs)
lengths = [L for _, L in runs]


def placebo_eq(rng):
    chosen = sorted(rng.sample(events, len(runs)))
    ls = lengths[:]
    rng.shuffle(ls)
    p = raw[:]
    for e, L in zip(chosen, ls):
        hold = p[e - 1]
        for t in range(e, min(e + L, len(SIG))):
            p[t] = hold
    out = {}
    for d, pi in zip(SIG, p):
        idx = C.finish(pi, *PATHS[d]["parts"])
        out[d] = None if idx is None else SH[idx]
    return out


rng = random.Random(20261201)
cl_c1 = CL(C1)
cl_draws = [CL(portfolio(placebo_eq(rng))) for _ in range(2000)]
p3 = (1 + sum(1 for x in cl_draws if x >= cl_c1)) / 2001
r3 = {"CL_C1": cl_c1, "CL_B": CL(B), "p": p3, "median": statistics.median(cl_draws), "runs": len(runs),
      "runLengths": sorted(lengths), "events": len(events), "runStartsAreEvents": run_starts_are_events,
      "rankFromTop": 1 + sum(1 for x in cl_draws if x > cl_c1)}

# ---------------------------------------------------------------- 门槛
c, b, kk = full["C1"], full["B"], full["K1"]
g = {
    "D1": {"value": c["mdd"] - b["mdd"], "need": ">= 0.03", "pass": c["mdd"] - b["mdd"] >= 0.03},
    "D2": {"value": c["cagr"] - b["cagr"], "need": ">= -0.005", "pass": c["cagr"] - b["cagr"] >= -0.005},
    "D3": {"value": c["cagr"] - kk["cagr"], "need": "> 0", "pass": c["cagr"] - kk["cagr"] > 0},
    "R1": {"h1": {"dMdd": win["h1"]["dMdd"], "dCagr": win["h1"]["dCagr"]},
           "h2": {"dMdd": win["h2"]["dMdd"], "dCagr": win["h2"]["dCagr"]},
           "pass": all(win[h]["dMdd"] > 0 and win[h]["dCagr"] >= -0.010 for h in ("h1", "h2"))},
    "R2": {"dMdd": sCl["mdd"] - sBl["mdd"], "dCagr": sCl["cagr"] - sBl["cagr"],
           "pass": sCl["mdd"] - sBl["mdd"] >= 0.03 and sCl["cagr"] - sBl["cagr"] >= -0.005},
    "R3": {"p": p3, "need": "<= 0.05", "pass": p3 <= 0.05},
    "R4": {**r4, "pass": r4["dMdd"] > 0},
    "R5": {"dMdd": sCc["mdd"] - sBc["mdd"], "dCagr": sCc["cagr"] - sBc["cagr"],
           "pass": sCc["mdd"] - sBc["mdd"] >= 0.03 and sCc["cagr"] - sBc["cagr"] >= -0.005},
    "R6": {"dMdd": win["r2015"]["dMdd"], "dCagr": win["r2015"]["dCagr"],
           "pass": win["r2015"]["dMdd"] > 0 and win["r2015"]["dCagr"] >= -0.010},
}
primary = g["D1"]["pass"] and g["D2"]["pass"] and g["D3"]["pass"]
robust = all(g[x]["pass"] for x in ("R1", "R2", "R3", "R4", "R5", "R6"))
verdict = "历史未证伪" if primary and robust else "部分成立（历史）" if primary else "不通过"
offense = {"O1": c["cagr"] - b["cagr"], "O2": c["mdd"] - b["mdd"], "O3": c["sharpe"] - b["sharpe"]}


# ---------------------------------------------------------------- 探索网格
def eq_delta(delta):
    pp = C.tier_paths(FRAMES, delta)
    return eq_from_idx({d: pp[d]["C1"] for d in SIG})


def eq_confirm(up_only=False):
    fin = [PATHS[d]["B"] for d in SIG]
    cur, out = fin[0], {}
    for i, d in enumerate(SIG):
        f = fin[i]
        if f is not None and f != cur:
            if cur is None or (up_only and f > cur) or (i > 0 and fin[i - 1] == f):
                cur = f
        out[d] = None if cur is None else SH[cur]
    return out


def eq_partial():
    out, e = {}, None
    for d in SIG:
        w = EQ_B[d]
        e = w if e is None else e + 0.5 * (w - e)
        out[d] = e
    return out


def eq_band():
    out, e = {}, None
    for d in SIG:
        w = EQ_B[d]
        if e is None or abs(w - e) > 0.15 + 1e-9:
            e = w
        out[d] = e
    return out


EXPLORE = [
    ("X1", "缓冲带 δ = 0.05", eq_delta(0.05)),
    ("X2", "缓冲带 δ = 0.15", eq_delta(0.15)),
    ("X3", "缓冲带 δ = 0.20", eq_delta(0.20)),
    ("X4", "最终档位连续两个月确认（L-017 D2 相邻写法，冷却中）", eq_confirm()),
    ("X5", "只对升档要求两个月确认", eq_confirm(up_only=True)),
    ("X6", "部分调整：每月只走一半", eq_partial()),
    ("X7", "仓位不交易区 15 个百分点", eq_band()),
]
explore = []
for xid, label, eq in EXPLORE:
    s = portfolio(eq)
    st = stats(s, MS, RF)
    pth = target_path(eq)
    row = {"id": xid, "label": label, **st, **path_stats(pth),
           "dCagr": st["cagr"] - sB["cagr"], "dMdd": st["mdd"] - sB["mdd"], "dSharpe": st["sharpe"] - sB["sharpe"]}
    for wn, w in (("h1", C.HALF1), ("h2", C.HALF2), ("r2015", C.RECENT)):
        ms = C.months(*w)
        a, bb = stats(s, ms, RF), stats(B, ms, RF)
        row[wn] = {"dCagr": a["cagr"] - bb["cagr"], "dMdd": a["mdd"] - bb["mdd"]}
    explore.append(row)

# ---------------------------------------------------------------- 报告项
per_year = {}
for y in ("2022", "2023", "2024", "2025", "2026"):
    ds = [d for d in SIG if d[:4] == y]
    prev = {nm: PATHS[C.add_month(ds[0], -1)][nm] for nm in ("B", "C1")}
    cnt = {"B": 0, "C1": 0}
    for d in ds:
        for nm in ("B", "C1"):
            if PATHS[d][nm] != prev[nm]:
                cnt[nm] += 1
            prev[nm] = PATHS[d][nm]
    per_year[y] = cnt

latest = SIG[-1]
results = {
    "study": "L-115", "generatedBy": "run.py", "window": list(C.MAIN), "delta": C.DELTA, "cost": COST,
    "verdict": verdict, "primaryPass": primary, "robustPass": robust,
    "full": full, "windows": win, "gates": g, "offenseReadings": offense,
    "lateOneMonth": {"B": sBl, "C1": sCl}, "costDouble": {"B": sBc, "C1": sCc},
    "segments": seg_rows, "placebo": r3, "explore": explore,
    "switchesPerYearRecent": per_year, "monthsDiffering": diff_months,
    "latest": {"month": latest, "B": C.TIER_IDS[PATHS[latest]["B"]], "C1": C.TIER_IDS[PATHS[latest]["C1"]],
               "R": PATHS[latest]["R"]},
    "dailyFlips": C.daily_flips(),
    "referenceCheck": {"bDiff": bdiff, "hDiff": hdiff},
}
(HERE / "results.json").write_text(json.dumps(results, ensure_ascii=False, indent=1) + "\n")
print(json.dumps({"verdict": verdict, "B": {k_: full["B"][k_] for k_ in ("cagr", "mdd", "sharpe", "turnoverPerYear", "switchesPerYear", "aba")},
                  "C1": {k_: full["C1"][k_] for k_ in ("cagr", "mdd", "sharpe", "turnoverPerYear", "switchesPerYear", "aba")},
                  "gates": {x: g[x]["pass"] for x in g}, "p3": p3}, ensure_ascii=False, indent=1))
