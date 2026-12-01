#!/usr/bin/env python3
"""L-118 主实现：低频数据超过最长沿用期就不计分（不 import 生产代码）。

读 inputs/radar-inputs.json（dump_inputs.mjs 用生产代码组装），自己实现 radar-v1 计分，
先逐月复现生产信号，再按 SPEC 第 3、4 节比较 B（沿用）与 C1（超期不计分）。输出 results.json。
"""
from __future__ import annotations

import bisect
import calendar
import json
import math
import random
import sys
from datetime import date
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
INP = json.loads((HERE / "inputs/radar-inputs.json").read_text())

DIMS = ["liquidity", "valuation", "crowding", "trading", "earnings"]
TIER_IDS = ["offense", "lean-offense", "neutral", "lean-defense", "defense"]
SHARE = {"offense": 1.0, "lean-offense": 0.85, "neutral": 0.70, "lean-defense": 0.50, "defense": 0.30}
HEAT_IDS = ["pe", "erp", "equityShare", "cashShare", "finraDebtYoy"]  # 影响热度的 5 项
MAIN_START, HALF_SPLIT = "1973-03", "2000-01"
OUTAGE_LAST_START = "2025-10"
COST = 0.001
SEED, DRAWS, BLOCK = 20261201, 2000, 24
IND = INP["indicators"]
IDS = list(IND.keys())


def stop(msg):
    raise SystemExit(f"停止：{msg}")


def month_end(d: str) -> str:
    y, m = int(d[:4]), int(d[5:7])
    return f"{y:04d}-{m:02d}-{calendar.monthrange(y, m)[1]:02d}"


def ordinal(s: str) -> int:
    return date.fromisoformat(s).toordinal()


def month_add(d: str, k: int) -> str:
    y, m = int(d[:4]), int(d[5:7]) - 1 + k
    return f"{y + m // 12:04d}-{m % 12 + 1:02d}"


def clean(x):
    return round(x * 1e10) / 1e10


def avg(xs):
    return sum(xs) / len(xs) if xs else None


def band(v, low, high, low_score=-1):
    return low_score if v <= low else (-low_score if v >= high else 0)


def score_of(i, value, rank, below):
    if value is None or not math.isfinite(value):
        return None
    if i == "baaChange":
        return band(value, -0.15, 0.20, 1)
    if i == "pe" or i == "equityShare":
        return None if rank is None else band(rank, 20, 80, 1)
    if i == "erp" or i == "cashShare":
        return None if rank is None else band(rank, 20, 80)
    if i == "finraDebtYoy":
        return band(value, -20, 30, 1)
    if i == "breadth":
        return band(value, 40, 60)
    if i == "volume":
        if below is None:
            return None
        return 0 if value < 1.10 else (-1 if below else 1)
    if i == "epsYoy":
        return band(value, -10, 10)
    stop(f"未知指标 {i}")


def percentile(value, ref):
    below = sum(1 for x in ref if x < value)
    equal = sum(1 for x in ref if x == value)
    return (below + equal / 2) / len(ref) * 100


def base_tier(s):
    if s is None:
        return None
    if s >= 0.50:
        return "offense"
    if s >= 0.15:
        return "lean-offense"
    if s <= -0.75:
        return "defense"
    if s <= -0.25:
        return "lean-defense"
    return "neutral"


def classify_heat(h):
    if h is None:
        return None
    return "hot" if h <= -0.5 else ("cold" if h >= 0.5 else "mid")


# ---------- 序列与逐项读数 ----------
SER = {}
for i in IDS:
    rows = IND[i]["rows"]
    SER[i] = {
        "obs": [ordinal(r[0]) for r in rows],
        "avail": [ordinal(r[1]) for r in rows],
        "availS": [r[1] for r in rows],
        "val": [r[2] for r in rows],
        "below": [r[3] for r in rows],
        "ranked": IND[i]["ranked"],
        "dim": IND[i]["dimension"],
        "limit": IND[i]["staleDays"],
    }

SIG = INP["signals"]
MONTHS = [s["d"] for s in SIG]
DATES = [month_end(d) for d in MONTHS]


def upper_bound(arr, x):
    # 与生产 upperBound 相同的二分（假设按可得日有序；自检里另外核对）
    lo, hi = 0, len(arr)
    while lo < hi:
        mid = (lo + hi) >> 1
        if arr[mid] <= x:
            lo = mid + 1
        else:
            hi = mid
    return lo


def reading(i, t_ord, cap_ord=None, avail_shift=0):
    """i 在 t 时可见的读数：(score, observed ordinal) 或 (None, None)。
    cap_ord：数据中断，只看到可得日 ≤ cap 的行；avail_shift：可得日整体推迟的天数（E5/E7 用 shift_months 另算）。"""
    s = SER[i]
    lim = t_ord if cap_ord is None else min(t_ord, cap_ord)
    k = upper_bound(s["avail"], lim)
    if k == 0:
        return None, None
    idx = k - 1
    v = s["val"][idx]
    rank = None
    if s["ranked"]:
        ref = [s["val"][j] for j in range(len(s["val"])) if s["avail"][j] <= lim]
        rank = None if len(ref) < 2 else percentile(v, ref)
    return score_of(i, v, rank, s["below"][idx]), s["obs"][idx]


def aggregate(scores):
    """scores: {id: score or None} → (dims list, composite, tier, heatScore, heat)"""
    dim_scores = []
    for dname in DIMS:
        xs = [scores[i] for i in IDS if SER[i]["dim"] == dname and scores.get(i) is not None]
        dim_scores.append(avg(xs))
    mean = avg([x for x in dim_scores if x is not None])
    comp = None if mean is None else clean(mean)
    val, crowd = dim_scores[1], dim_scores[2]
    heat_score = avg([x for x in (val, crowd) if x is not None])
    return dim_scores, comp, base_tier(comp), heat_score, classify_heat(heat_score)


def month_readings(shift=None):
    """每个信号月每项的 (score, age)。shift：{id: 月数} 可得日推迟（重建可得日）。"""
    out = []
    for t in DATES:
        t_ord = ordinal(t)
        row = {}
        for i in IDS:
            if shift and shift.get(i):
                sc, ob = reading_shifted(i, t, shift[i])
            else:
                sc, ob = reading(i, t_ord)
            row[i] = (sc, None if ob is None else t_ord - ob)
        out.append(row)
    return out


def reading_shifted(i, t, months):
    """可得日推迟 months 个月：可得日 a → a 所在月份后第 months 个月的月末（a 本来就是月末时即平移月末）。"""
    s = SER[i]
    shifted = [ordinal(month_end(month_add(a[:7], months))) for a in s["availS"]]
    t_ord = ordinal(t)
    k = upper_bound(shifted, t_ord)
    if k == 0:
        return None, None
    idx = k - 1
    v = s["val"][idx]
    rank = None
    if s["ranked"]:
        ref = [s["val"][j] for j in range(len(s["val"])) if shifted[j] <= t_ord]
        rank = None if len(ref) < 2 else percentile(v, ref)
    return score_of(i, v, rank, s["below"][idx]), s["obs"][idx]


def apply_rule(row, factor=None, limits=None):
    """row: {id: (score, age)} → 计分字典。factor=None 为 B（沿用）；否则 C1 按 limit×factor 判超期。"""
    out = {}
    for i in IDS:
        sc, age = row[i]
        if factor is not None and sc is not None:
            lim = (limits or {}).get(i, SER[i]["limit"] * factor)
            if age > lim:
                sc = None
        out[i] = sc
    return out


# ---------- 自检：B 逐月复现生产信号 ----------
READ0 = month_readings()
mono_bad = [i for i in IDS if any(SER[i]["avail"][j] > SER[i]["avail"][j + 1] for j in range(len(SER[i]["avail"]) - 1))]
max_err = 0.0
for k, sig in enumerate(SIG):
    dims, comp, tier, hs, heat = aggregate(apply_rule(READ0[k]))
    if (comp is None) != (sig["score"] is None) or tier != sig["radar"] or heat != sig["heat"]:
        stop(f"{sig['d']} 复现失败：{comp} {tier} {heat} 对 {sig['score']} {sig['radar']} {sig['heat']}")
    if comp is not None:
        max_err = max(max_err, abs(comp - sig["score"]))
    for a, b in zip(dims, sig["dims"]):
        if (a is None) != (b is None) or (a is not None and abs(a - b) > 1e-9):
            stop(f"{sig['d']} 维度分不一致 {dims} 对 {sig['dims']}")
if max_err > 1e-9:
    stop(f"综合分最大误差 {max_err}")
SELFCHECK = {"months": len(SIG), "compositeMaxErr": max_err, "tierMatch": len(SIG), "heatMatch": len(SIG),
             "availNotMonotone": mono_bad}


# ---------- 回测 ----------
RET = INP["returns"]
CRET = INP["closeReturns"]


def backtest(tiers, rets=RET, lag=2, cost=0.0, start=MAIN_START, end="9999-12"):
    rows = []
    prev_w = None
    for k, d in enumerate(MONTHS):
        rd = month_add(d, lag)
        if rd < start or rd > end or rd not in rets:
            continue
        spx, cash = rets[rd]
        tier = tiers[k]
        if cash is None or tier is None:
            continue
        w = SHARE[tier]
        c = 0.0 if prev_w is None else cost * abs(w - prev_w)
        prev_w = w
        rows.append((rd, w, w * spx + (1 - w) * cash - c, cash))
    return rows


def perf(rows):
    r = [x[2] for x in rows]
    ex = [x[2] - x[3] for x in rows]
    wealth, peak, worst = 1.0, 1.0, 0.0
    for x in r:
        wealth *= 1 + x
        peak = max(peak, wealth)
        worst = min(worst, wealth / peak - 1)
    cagr = wealth ** (12 / len(r)) - 1
    m = avg(ex)
    sd = math.sqrt(sum((x - m) ** 2 for x in ex) / (len(ex) - 1))
    sw = sum(1 for k in range(1, len(rows)) if rows[k][1] != rows[k - 1][1]) * 12 / len(rows)
    return {"cagr": cagr, "maxDd": worst, "sharpe": math.sqrt(12) * m / sd, "avgEquity": avg([x[1] for x in rows]),
            "switchesPerYear": sw, "months": len(rows), "from": rows[0][0], "to": rows[-1][0]}


prod_bt = perf(backtest([s["radar"] for s in SIG]))
SELFCHECK["prodRadarBacktest"] = prod_bt


def series_for(read, factor=None, limits=None):
    out = []
    for row in read:
        sc = apply_rule(row, factor, limits)
        out.append(aggregate(sc))
    return out


def replay(read, factor, limits=None, label=""):
    b = series_for(read)
    c = series_for(read, factor, limits)
    dropped = {i: [] for i in IDS}
    for k, row in enumerate(read):
        for i in IDS:
            sc, age = row[i]
            if sc is None:
                continue
            lim = (limits or {}).get(i, SER[i]["limit"] * factor)
            if age > lim:
                dropped[i].append(MONTHS[k])
    diff_months = sorted({m for v in dropped.values() for m in v})
    tb, tc = [x[2] for x in b], [x[2] for x in c]
    hb, hc = [x[4] for x in b], [x[4] for x in c]
    n = len(read)
    res = {
        "label": label,
        "droppedMonthsByIndicator": {i: len(v) for i, v in dropped.items()},
        "droppedExamples": {i: v[:6] + (["…"] + v[-3:] if len(v) > 9 else v[6:]) for i, v in dropped.items() if v},
        "monthsWithAnyDrop": len(diff_months),
        "tierAgreement": sum(1 for x, y in zip(tb, tc) if x == y) / n,
        "heatAgreement": sum(1 for x, y in zip(hb, hc) if x == y) / n,
        "tierDiffMonths": [MONTHS[k] for k in range(n) if tb[k] != tc[k]][:40],
        "heatDiffMonths": [MONTHS[k] for k in range(n) if hb[k] != hc[k]][:40],
    }
    perf_rows = {}
    for name, kw in {
        "main": {}, "half1": {"end": "1999-12"}, "half2": {"start": HALF_SPLIT},
        "since2015": {"start": "2015-01"}, "since2020": {"start": "2020-01"}, "since2023": {"start": "2023-01"},
        "lag3": {"lag": 3}, "cost1x": {"cost": COST}, "cost2x": {"cost": 2 * COST},
        "closeMain": {"rets": CRET},
    }.items():
        perf_rows[name] = {"B": perf(backtest(tb, **kw)), "C1": perf(backtest(tc, **kw))}
    res["perf"] = perf_rows
    return res, tb, tc, hb, hc


main_res, TB, TC, HB, HC = replay(READ0, 1.0, label="C1 主写法（实际数据）")

# N 判定
p = main_res["perf"]
def n12(key):
    b, c = p[key]["B"], p[key]["C1"]
    return {"dCagrPp": (c["cagr"] - b["cagr"]) * 100, "dMddPp": (c["maxDd"] - b["maxDd"]) * 100,
            "N1": c["cagr"] >= b["cagr"] - 0.005, "N2": c["maxDd"] >= b["maxDd"] - 0.03}

masters_same = True  # 宏观攻守档位来自生产信号，B 与 C1 共用同一字段（雷达计分不进入 v2.2）
N = {
    "N0": masters_same,
    "main": n12("main"),
    "N3_heatAgreement": main_res["heatAgreement"],
    "N3": main_res["heatAgreement"] >= 0.98,
    "noMaterialDifference": main_res["monthsWithAnyDrop"] < 12,
    "lag3": n12("lag3"), "cost2x": n12("cost2x"), "since2015": n12("since2015"),
}

# ---------- 数据中断模拟 ----------
TRUTH = [aggregate(apply_rule(r)) for r in READ0]


def outage(factor=1.0, length=12):
    cells = []  # (i, s_index, t_index, heat_b_wrong, heat_c_wrong, tier_b_wrong, tier_c_wrong, abs errs...)
    last_start = MONTHS.index(OUTAGE_LAST_START) if length == 12 else len(MONTHS) - 1 - length
    for i in IDS:
        lim = SER[i]["limit"] * factor
        for si in range(0, last_start + 1):
            cap = ordinal(DATES[si])
            sc_frozen, ob = reading(i, cap)
            if ob is None:
                continue
            for ti in range(si + 1, si + 1 + length):
                if ti >= len(MONTHS):
                    break
                t_ord = ordinal(DATES[ti])
                age = t_ord - ob
                if age <= lim:
                    continue
                base = {j: READ0[ti][j][0] for j in IDS}
                base_b = dict(base)
                base_b[i] = sc_frozen
                base_c = dict(base)
                base_c[i] = None
                _, cb, tb_, hsb, hb_ = aggregate(base_b)
                _, cc, tc_, hsc, hc_ = aggregate(base_c)
                _, ct, tt, hst, ht = TRUTH[ti]
                cells.append({
                    "i": i, "s": MONTHS[si], "t": MONTHS[ti],
                    "hb": hb_ != ht, "hc": hc_ != ht, "gb": tb_ != tt, "gc": tc_ != tt,
                    "eb": None if cb is None or ct is None else abs(cb - ct),
                    "ec": None if cc is None or ct is None else abs(cc - ct),
                    "hsb": None if hsb is None or hst is None else abs(hsb - hst),
                    "hsc": None if hsc is None or hst is None else abs(hsc - hst),
                })
    return cells


def rates(cells, start=None, end=None, exclude=None):
    sel = [c for c in cells if (start is None or c["s"] >= start) and (end is None or c["s"] <= end)
           and (exclude is None or c["i"] != exclude)]
    heat = [c for c in sel if c["i"] in HEAT_IDS]
    def r(xs, key):
        return None if not xs else sum(1 for c in xs if c[key]) / len(xs)
    def m(xs, key):
        v = [c[key] for c in xs if c[key] is not None]
        return avg(v)
    return {
        "cellsTier": len(sel), "cellsHeat": len(heat),
        "H_B": r(heat, "hb"), "H_C1": r(heat, "hc"), "G_B": r(sel, "gb"), "G_C1": r(sel, "gc"),
        "maeScoreB": m(sel, "eb"), "maeScoreC1": m(sel, "ec"), "maeHeatB": m(heat, "hsb"), "maeHeatC1": m(heat, "hsc"),
    }


def improvements(rt):
    h = None if rt["H_B"] is None else (rt["H_B"] - rt["H_C1"]) * 100
    g = None if rt["G_B"] is None else (rt["G_B"] - rt["G_C1"]) * 100
    return h, g


CELLS = outage()
A_all = rates(CELLS)
h_imp, g_imp = improvements(A_all)
A1 = (h_imp is not None and h_imp >= -1.0) and (g_imp is not None and g_imp >= -1.0)
cands = [(x, k) for x, k in ((h_imp, "H"), (g_imp, "G")) if x is not None and x >= 2.0]
A2 = bool(cands)
adv = max(cands)[1] if cands else (("H" if (h_imp or -9) >= (g_imp or -9) else "G"))


def imp_of(rt, key):
    h, g = improvements(rt)
    return h if key == "H" else g


def other_of(rt, key):
    h, g = improvements(rt)
    return g if key == "H" else h


per_ind = {i: rates([c for c in CELLS if c["i"] == i]) for i in IDS}

def episode_returns(length=12):
    """另报：每个中断窗口里「按综合分持仓」的复合收益，B / C1 与真值之差的平均绝对值（百分点）。"""
    diffs_b, diffs_c = [], []
    last_start = MONTHS.index(OUTAGE_LAST_START)
    for i in IDS:
        lim = SER[i]["limit"]
        for si in range(0, last_start + 1):
            cap = ordinal(DATES[si])
            sc_frozen, ob = reading(i, cap)
            if ob is None:
                continue
            gb = gc = gt = 1.0
            touched = False
            ok = True
            for ti in range(si + 1, min(si + 1 + length, len(MONTHS))):
                rd = month_add(MONTHS[ti], 2)
                if rd not in RET or RET[rd][1] is None:
                    ok = False
                    break
                spx, cash = RET[rd]
                base = {j: READ0[ti][j][0] for j in IDS}
                bb = dict(base); bb[i] = sc_frozen
                cc = dict(base)
                if ordinal(DATES[ti]) - ob > lim:
                    cc[i] = None
                    touched = True
                else:
                    cc[i] = sc_frozen
                tier_b, tier_c, tier_t = aggregate(bb)[2], aggregate(cc)[2], TRUTH[ti][2]
                if None in (tier_b, tier_c, tier_t):
                    ok = False
                    break
                gb *= 1 + SHARE[tier_b] * spx + (1 - SHARE[tier_b]) * cash
                gc *= 1 + SHARE[tier_c] * spx + (1 - SHARE[tier_c]) * cash
                gt *= 1 + SHARE[tier_t] * spx + (1 - SHARE[tier_t]) * cash
            if ok and touched:
                diffs_b.append(abs(gb - gt) * 100)
                diffs_c.append(abs(gc - gt) * 100)
    return {"episodes": len(diffs_b), "maeWindowReturnB_pp": avg(diffs_b), "maeWindowReturnC1_pp": avg(diffs_c)}


EPI = episode_returns()

R = {}
r1a, r1b = rates(CELLS, end="1999-12"), rates(CELLS, start="2000-01")
R["R1"] = {"first": r1a, "second": r1b,
           "pass": all((imp_of(x, adv) or -1) > 0 and (other_of(x, adv) is None or other_of(x, adv) >= -2.0)
                       for x in (r1a, r1b))}
R["R2"] = {"lag3": N["lag3"], "pass": N["lag3"]["N1"] and N["lag3"]["N2"]}

# R3 循环分块自助法：以起始月为单位
starts = sorted({c["s"] for c in CELLS})
by_start = {s: [0.0, 0] for s in starts}
for c in CELLS:
    if adv == "H" and c["i"] not in HEAT_IDS:
        continue
    kb, kc = ("hb", "hc") if adv == "H" else ("gb", "gc")
    by_start[c["s"]][0] += int(c[kb]) - int(c[kc])
    by_start[c["s"]][1] += 1
all_starts = [m for m in MONTHS if m <= OUTAGE_LAST_START]
vec = [by_start.get(s, [0.0, 0]) for s in all_starts]
obs_num = sum(v[0] for v in vec)
obs_den = sum(v[1] for v in vec)
rng = random.Random(SEED)
n = len(vec)
boot = []
for _ in range(DRAWS):
    num = den = 0.0
    got = 0
    while got < n:
        st = rng.randrange(n)
        for k in range(BLOCK):
            if got >= n:
                break
            v = vec[(st + k) % n]
            num += v[0]
            den += v[1]
            got += 1
    boot.append(num / den if den else 0.0)
# 单侧 p：改善 ≤ 0 的概率（以自助分布中心化到 0 的写法）
obs_rate = obs_num / obs_den if obs_den else 0.0
centered = [b - obs_rate for b in boot]
p_val = (sum(1 for x in centered if x >= obs_rate) + 1) / (DRAWS + 1)
R["R3"] = {"metric": adv, "improvementPp": obs_rate * 100, "p": p_val, "holmM": 2, "threshold": 0.05, "pass": p_val <= 0.05 and obs_rate > 0}

contrib = {}
for i in IDS:
    rt = per_ind[i]
    key_b, key_c = ("H_B", "H_C1") if adv == "H" else ("G_B", "G_C1")
    if adv == "H" and i not in HEAT_IDS:
        continue
    cnt = rt["cellsHeat"] if adv == "H" else rt["cellsTier"]
    if rt[key_b] is None:
        continue
    contrib[i] = (rt[key_b] - rt[key_c]) * cnt
best = max(contrib, key=contrib.get) if contrib else None
r4 = rates(CELLS, exclude=best)
R["R4"] = {"dropped": best, "rates": r4, "pass": (imp_of(r4, adv) or -1) > 0}
R["R5"] = {"cost2x": N["cost2x"], "pass": N["cost2x"]["N1"] and N["cost2x"]["N2"]}
r6 = rates(CELLS, start="2015-01")
R["R6"] = {"outage2015": r6, "outage2020": rates(CELLS, start="2020-01"), "outage2023": rates(CELLS, start="2023-01"),
           "replay2015": N["since2015"],
           "pass": (imp_of(r6, adv) or -1) > 0 and (other_of(r6, adv) is None or other_of(r6, adv) >= -2.0)
           and N["since2015"]["N1"] and N["since2015"]["N2"]}

N_pass = N["N0"] and N["main"]["N1"] and N["main"]["N2"] and N["N3"]
R_pass = all(R[k]["pass"] for k in R)
if not N_pass or not A1:
    verdict = "不采用"
elif not A2:
    verdict = "无实质差别，可按数据纪律采用"
elif R_pass:
    verdict = "历史未证伪，可以采用（数据纪律）"
else:
    verdict = "部分成立（历史）"

# ---------- 探索 ----------
explore = {}
for name, f in (("E1", 0.5), ("E2", 1.5)):
    rr, *_ = replay(READ0, f, label=f"沿用期 × {f}")
    explore[name] = {"replay": {k: rr[k] for k in ("droppedMonthsByIndicator", "monthsWithAnyDrop", "tierAgreement", "heatAgreement")},
                     "perfMain": rr["perf"]["main"], "outage": rates(outage(f))}
for name, L in (("E3", 6), ("E4", 24)):
    explore[name] = {"outage": rates(outage(1.0, L)), "length": L}
SLOW = {i: 1 for i in ("equityShare", "cashShare", "epsYoy", "breadth", "finraDebtYoy")}
read5 = month_readings(SLOW)
rr, *_ = replay(read5, 1.0, label="E5 可得日再推迟 1 个月")
explore["E5"] = {"replay": {k: rr[k] for k in ("droppedMonthsByIndicator", "droppedExamples", "monthsWithAnyDrop", "tierAgreement", "heatAgreement")},
                 "perfMain": rr["perf"]["main"], "perfSince2015": rr["perf"]["since2015"]}
lim6 = {i: (122 if IND[i]["frequency"] == "quarterly" else 61) for i in IDS}
rr, *_ = replay(READ0, 1.0, limits=lim6, label="E6 季度 122 天 / 月度 61 天")
explore["E6"] = {"limits": lim6, "replay": {k: rr[k] for k in ("droppedMonthsByIndicator", "monthsWithAnyDrop", "tierAgreement", "heatAgreement")},
                 "perfMain": rr["perf"]["main"], "perfSince2015": rr["perf"]["since2015"]}
read7 = month_readings({"baaChange": 1})
rr, *_ = replay(read7, 1.0, label="E7 企业债利差晚一个月")
explore["E7"] = {"replay": {k: rr[k] for k in ("droppedMonthsByIndicator", "monthsWithAnyDrop", "tierAgreement", "heatAgreement")},
                 "perfMain": rr["perf"]["main"]}

# 最大年龄（正常节奏）
max_age = {}
for i in IDS:
    ages = [READ0[k][i][1] for k in range(len(MONTHS)) if READ0[k][i][1] is not None and MONTHS[k] >= "1973-01"]
    ages_recent = [READ0[k][i][1] for k in range(len(MONTHS)) if READ0[k][i][1] is not None and MONTHS[k] >= "2000-01"]
    max_age[i] = {"max": max(ages) if ages else None, "maxSince2000": max(ages_recent) if ages_recent else None,
                  "limit": SER[i]["limit"], "firstMonthScored": next((MONTHS[k] for k in range(len(MONTHS)) if READ0[k][i][0] is not None), None),
                  "latestObserved": IND[i]["rows"][-1][0] if IND[i]["rows"] else None}

# 当前（最后一个信号月）读数年龄
last = {i: READ0[-1][i][1] for i in IDS}

out = {
    "id": "L-118", "generatedFrom": "inputs/radar-inputs.json", "today": INP["today"],
    "selfCheck": SELFCHECK,
    "maxAge": max_age, "lastSignalMonth": MONTHS[-1], "lastAges": last,
    "replay": main_res, "N": N,
    "outage": {"length": 12, "cells": len(CELLS), "all": A_all, "improvementHpp": h_imp, "improvementGpp": g_imp,
               "A1": A1, "A2": A2, "advantageMetric": adv, "perIndicator": per_ind, "windowReturns": EPI},
    "R": R, "Npass": N_pass, "Rpass": R_pass, "verdict": verdict,
    "explore": explore,
}
(HERE / "results.json").write_text(json.dumps(out, ensure_ascii=False, indent=1))
print(json.dumps({"selfCheck": {k: SELFCHECK[k] for k in ("months", "compositeMaxErr", "availNotMonotone")},
                  "prod": prod_bt, "maxAge": max_age, "monthsWithAnyDrop": main_res["monthsWithAnyDrop"],
                  "N": N["main"], "N3": N["N3_heatAgreement"], "outage": A_all, "h": h_imp, "g": g_imp,
                  "epi": EPI, "adv": adv, "R": {k: R[k]["pass"] for k in R}, "R3p": R["R3"]["p"], "verdict": verdict}, ensure_ascii=False, indent=1))
