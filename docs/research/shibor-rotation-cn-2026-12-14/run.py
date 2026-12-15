"""L-145 主实现：Shibor 3M「看方向」成长 / 红利轮动。按 SPEC.md（冻结后不改）计算，输出 results.json。

用法（仓库根目录）：research-py/.venv/bin/python -I docs/research/shibor-rotation-cn-2026-12-14/run.py
"""
import gzip
import hashlib
import json
import math
import os
from datetime import date

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
MAN = json.load(open(os.path.join(HERE, "inputs-manifest.json")))
blob = open(os.path.join(HERE, "inputs.json.gz"), "rb").read()
assert hashlib.sha256(blob).hexdigest() == MAN["_file"]["inputs.json.gz_sha256"], "快照 SHA-256 不符"
RAW = json.loads(gzip.decompress(blob))

KAPPA = 0.001
FEE = 0.005 / 244
ANCHOR = "2010-07-01"
END = "2026-11-30"
L135_P = {"L-135 C1": 0.220, "L-135 C2": 0.045}

# ---------- 日历与对齐 ----------
CAL = [d for d, _ in RAW["csi_H00300"]]
IDX = {d: i for i, d in enumerate(CAL)}
N = len(CAL)


def aligned(key):
    """按日历对齐的收盘，起点前 NaN，缺失沿用前值。"""
    src = dict(RAW[key])
    out, last = np.full(N, np.nan), np.nan
    for i, d in enumerate(CAL):
        if d in src:
            last = src[d]
        out[i] = last
    return out


def rets(px):
    r = np.full(N, np.nan)
    r[1:] = px[1:] / px[:-1] - 1
    return r


PX = {k: aligned(k) for k in ["cni_399606", "csi_H00922", "csi_H20269", "csi_H00300", "csi_H00918", "csi_H00905"]}
R = {k: rets(v) for k, v in PX.items()}

# Shibor asof
SH = sorted((d, float(v)) for d, v in RAW["shibor_3m"])
SH_D = [d for d, _ in SH]
SH_V = [v for _, v in SH]


def shibor_asof(d):
    import bisect
    j = bisect.bisect_right(SH_D, d) - 1
    return SH_V[j] if j >= 0 else None


# 月末交易日
MONTH_ENDS = []
for i, d in enumerate(CAL):
    if i == N - 1 or CAL[i + 1][:7] != d[:7]:
        if i < N - 1:  # 数据最后一天所在月未结束则不算月末
            MONTH_ENDS.append(i)
ME_S = [shibor_asof(CAL[i]) for i in MONTH_ENDS]


def signals(lookback=3, inverse=False):
    """返回 {月末日历下标: 'G'/'D'}；整数比较（×10000 取整）。"""
    out = {}
    for j, i in enumerate(MONTH_ENDS):
        if j < lookback - 1:
            continue
        vals = ME_S[j - lookback + 1: j + 1]
        if any(v is None for v in vals):
            continue
        iv = [round(v * 10000) for v in vals]
        growth = lookback * iv[-1] <= sum(iv)
        if inverse:
            growth = not growth
        out[i] = "G" if growth else "D"
    return out


def signals_x5(min_bp=5):
    """X5：方向变了且 |S − 均值| ≥ 5 基点才切换。"""
    out, cur = {}, None
    for j, i in enumerate(MONTH_ENDS):
        if j < 2 or any(v is None for v in ME_S[j - 2: j + 1]):
            continue
        iv = [round(v * 10000) for v in ME_S[j - 2: j + 1]]
        diff3 = 3 * iv[-1] - sum(iv)  # 单位 1e-4 % × 3
        want = "G" if diff3 <= 0 else "D"
        if cur is None or (want != cur and abs(diff3) >= min_bp * 100 * 3):
            cur = want
        out[i] = cur
    return out


def schedule(sig, lag):
    """执行日（日历下标）→ 目标腿。lag = 0 当日收盘，1 次一交易日，2 第二个交易日。"""
    return {i + lag: leg for i, leg in sig.items() if i + lag < N}


# ---------- 回测引擎 ----------
def run(legs, sched, anchor=ANCHOR, end=END, kappa=KAPPA, fee=FEE, mode="rotate"):
    """legs: {'G': r, 'D': r}；mode rotate 全仓单腿，mix 各半（执行日调回）。
    返回 (dates, daily returns, holding label per day, switches)。"""
    a, e = IDX[anchor], IDX[end]
    exec_days = sorted(k for k in sched if k <= a)
    target0 = sched[exec_days[-1]] if mode == "rotate" else None
    names = ["G", "D"]

    def tw(t):
        return np.array([1.0, 0.0]) if t == "G" else np.array([0.0, 1.0]) if t == "D" else np.array([0.5, 0.5])

    w = tw(target0 if mode == "rotate" else "M")
    nav = 1.0 - kappa * 1.0
    vals = w * nav
    out_r, out_lab, switches = [], [], 0
    prev_nav = 1.0
    cur = target0
    for s in range(a + 1, e + 1):
        g = np.array([legs[n][s] for n in names])
        g = np.where(np.isnan(g), 0.0, g)
        vals = vals * (1 + g - fee)
        nav = vals.sum()
        if s in sched:
            tgt = sched[s] if mode == "rotate" else "M"
            wn = tw(tgt)
            turn = np.abs(wn - vals / nav).sum()
            if turn > 1e-12:
                nav -= kappa * turn * nav
                if mode == "rotate" and tgt != cur:
                    switches += 1
            vals = wn * nav
            cur = tgt
        out_r.append(nav / prev_nav - 1)
        out_lab.append(cur)
        prev_nav = nav
    return CAL[a + 1: e + 1], np.array(out_r), out_lab, switches


def run_labels(legs, labels_by_period, period_starts, anchor=ANCHOR, end=END, kappa=KAPPA, fee=FEE):
    """按「每段持哪条腿」重算（R3 平移用）。period_starts[0] = anchor 下标。"""
    sched = {p: l for p, l in zip(period_starts, labels_by_period)}
    return run(legs, sched, anchor, end, kappa, fee)


def hold(r, a=ANCHOR, e=END, fee=FEE):
    ia, ie = IDX[a], IDX[e]
    x = r[ia + 1: ie + 1]
    x = np.where(np.isnan(x), 0.0, x) - fee
    return x


# ---------- 指标 ----------
D_ANCHOR = date.fromisoformat(ANCHOR)
D_END = date.fromisoformat(END)
N_MAIN = IDX[END] - IDX[ANCHOR]
T = N_MAIN / ((D_END - D_ANCHOR).days / 365.25)


def cagr(r):
    return float(np.prod(1 + r) ** (T / len(r)) - 1)


def mdd(r):
    nav = np.cumprod(1 + r)
    peak = np.maximum.accumulate(np.concatenate([[1.0], nav]))[1:]
    return float(-(nav / peak - 1).min())


def cash_daily(dates):
    out = []
    for d in dates:
        i = IDX[d]
        out.append(shibor_asof(CAL[i - 1]) / 100 / T)
    return np.array(out)


def sharpe(r, dates):
    x = r - cash_daily(dates)
    return float(x.mean() / x.std(ddof=1) * math.sqrt(T))


def vol(r):
    return float(r.std(ddof=1) * math.sqrt(T))


def stats(r, dates):
    return {"cagr": cagr(r), "mdd": mdd(r), "sharpe": sharpe(r, dates), "vol": vol(r), "final": float(np.prod(1 + r))}


def score(sc, sx):
    return 100 * ((sc["cagr"] - sx["cagr"]) - (sc["mdd"] - sx["mdd"]))


def sub(dates, r, start=None, end=None):
    m = [(start is None or d >= start) and (end is None or d <= end) for d in dates]
    return [d for d, k in zip(dates, m) if k], r[np.array(m)]


def yearly(dates, r):
    out = {}
    for y in sorted({d[:4] for d in dates}):
        _, x = sub(dates, r, y + "-01-01", y + "-12-31")
        out[y] = float(np.prod(1 + x) - 1)
    return out


# ---------- 候选 ----------
SIG = signals()
SCHED = schedule(SIG, 1)
CANDS = {"C1": {"G": R["cni_399606"], "D": R["csi_H00922"]},
         "C2": {"G": R["cni_399606"], "D": R["csi_H20269"]}}
H_DATES = CAL[IDX[ANCHOR] + 1: IDX[END] + 1]
H_R = hold(R["csi_H00300"], fee=0.0)
H_S = stats(H_R, H_DATES)


def evaluate(legs, kappa=KAPPA, sched=SCHED):
    d, r, lab, sw = run(legs, sched, kappa=kappa)
    _, rb, _, _ = run(legs, sched, kappa=kappa, mode="mix")
    return d, r, rb, lab, sw


def gates(name, legs):
    d, r, rb, lab, sw = evaluate(legs)
    sc, sb = stats(r, d), stats(rb, d)
    g1 = score(sc, H_S) > 0 and sc["cagr"] >= H_S["cagr"] - 0.01
    g2 = sc["cagr"] > sb["cagr"] and score(sc, sb) > 0

    # R3：月度持仓序列循环平移
    a = IDX[ANCHOR]
    starts = [a] + sorted(k for k in SCHED if a < k <= IDX[END])
    labels = []
    for p in starts:
        labels.append(SCHED[max(k for k in SCHED if k <= p)])
    M = len(labels)
    base = cagr(r)
    ge, K = 0, 0
    for k in range(3, M - 2):
        sh = labels[k:] + labels[:k]
        _, rk, _, _ = run_labels(legs, sh, starts)
        K += 1
        if cagr(rk) >= base - 1e-15:
            ge += 1
    p_r3 = (1 + ge) / (K + 1)

    # R1 两半
    h = len(r) // 2
    halves = []
    for sl in (slice(0, h), slice(h, None)):
        rc, rbb, rh = r[sl], rb[sl], H_R[sl]
        hc = {"cagr": cagr(rc), "mdd": mdd(rc)}
        hb = {"cagr": cagr(rbb), "mdd": mdd(rbb)}
        hh = {"cagr": cagr(rh), "mdd": mdd(rh)}
        halves.append({"from": d[sl][0], "to": d[sl][-1], "C": hc, "B": hb, "H": hh,
                       "pass": hc["cagr"] > hb["cagr"] and score(hc, hh) > 0})
    r1 = all(x["pass"] for x in halves)

    # R2 晚一天
    d2, r2c, rb2, _, _ = evaluate(legs, sched=schedule(SIG, 2))
    s2c, s2b = stats(r2c, d2), stats(rb2, d2)
    r2 = (score(s2c, H_S) > 0 and s2c["cagr"] >= H_S["cagr"] - 0.01) and (s2c["cagr"] > s2b["cagr"] and score(s2c, s2b) > 0)

    # R4 去掉最好一年
    yc, yb = yearly(d, r), yearly(d, rb)
    best = max(yc, key=lambda y: math.log(1 + yc[y]) - math.log(1 + yb[y]))
    keep = np.array([x[:4] != best for x in d])
    r4c, r4b = cagr(r[keep]), cagr(rb[keep])
    r4 = r4c > r4b

    # R5 成本翻倍
    d5, r5c, rb5, _, _ = evaluate(legs, kappa=2 * KAPPA)
    s5c, s5b = stats(r5c, d5), stats(rb5, d5)
    r5 = (score(s5c, H_S) > 0 and s5c["cagr"] >= H_S["cagr"] - 0.01) and (s5c["cagr"] > s5b["cagr"] and score(s5c, s5b) > 0)

    # R6 2018 起
    d6, r6c = sub(d, r, "2018-01-02")
    _, r6b = sub(d, rb, "2018-01-02")
    _, r6h = sub(H_DATES, H_R, "2018-01-02")
    s6c, s6b, s6h = ({"cagr": cagr(x), "mdd": mdd(x)} for x in (r6c, r6b, r6h))
    r6 = s6c["cagr"] > s6b["cagr"] and score(s6c, s6h) > 0

    years = (D_END - D_ANCHOR).days / 365.25
    return {
        "dates": d, "r": r, "rb": rb, "labels": lab,
        "out": {
            "C": sc, "B": sb, "switches": sw, "switchesPerYear": sw / years,
            "growthShare": sum(1 for x in lab if x == "G") / len(lab),
            "scoreVsH": score(sc, H_S), "scoreVsB": score(sc, sb),
            "G1": g1, "G2": g2,
            "R3": {"p": p_r3, "K": K, "M": M},
            "R1": {"pass": r1, "halves": halves},
            "R2": {"pass": r2, "C": s2c, "B": s2b},
            "R4": {"pass": r4, "bestYear": best, "C": r4c, "B": r4b},
            "R5": {"pass": r5, "C": s5c, "B": s5b},
            "R6": {"pass": r6, "C": s6c, "B": s6b, "H": s6h},
            "yearly": {"C": yc, "B": yb, "H": yearly(H_DATES, H_R)},
        },
    }


RES = {name: gates(name, legs) for name, legs in CANDS.items()}

# Holm（m = 4，含 L-135 两个）
ps = dict(L135_P)
for n in RES:
    ps["L-145 " + n] = RES[n]["out"]["R3"]["p"]
order = sorted(ps, key=lambda k: ps[k])
adj, run_max = {}, 0.0
for j, k in enumerate(order):
    run_max = max(run_max, (len(order) - j) * ps[k])
    adj[k] = min(1.0, run_max)
for n in RES:
    o = RES[n]["out"]
    o["R3"]["pHolm"] = adj["L-145 " + n]
    o["G3"] = adj["L-145 " + n] <= 0.10
    main = o["G1"] and o["G2"] and o["G3"]
    rob = all(o[k]["pass"] for k in ("R1", "R2", "R4", "R5", "R6"))
    o["verdict"] = "历史未证伪" if main and rob else "部分成立（历史）" if main else "不通过"
    o["failed"] = [k for k in ("G1", "G2", "G3") if not o[k]] + [k for k in ("R1", "R2", "R4", "R5", "R6") if not o[k]["pass"]]

# ---------- 报告项 ----------
legs_hold = {}
for key, lab in [("cni_399606", "G"), ("csi_H00922", "D1"), ("csi_H20269", "D2")]:
    x = hold(R[key])
    legs_hold[lab] = {**stats(x, H_DATES), "yearly": yearly(H_DATES, x)}


def window_value(dates, r, start, end):
    dd, x = sub(dates, r, None, end)
    k = [i for i, d in enumerate(dd) if d <= start]
    i0 = k[-1] + 1 if k else 0
    return float(np.prod(1 + x[i0:]))


VIDEO = {}
for n in RES:
    d, r, rb = RES[n]["dates"], RES[n]["r"], RES[n]["rb"]
    VIDEO[n] = {"C": window_value(d, r, "2016-11-30", END), "B": window_value(d, rb, "2016-11-30", END),
                "C2026": window_value(d, r, "2025-12-31", END), "B2026": window_value(d, rb, "2025-12-31", END)}
VIDEO["H"] = window_value(H_DATES, H_R, "2016-11-30", END)
VIDEO["H2026"] = window_value(H_DATES, H_R, "2025-12-31", END)
for lab, key in [("G", "cni_399606"), ("D1", "csi_H00922"), ("D2", "csi_H20269")]:
    x = hold(R[key])
    VIDEO[lab] = window_value(H_DATES, x, "2016-11-30", END)
    VIDEO[lab + "2026"] = window_value(H_DATES, x, "2025-12-31", END)

# X1 视频口径（当日收盘、万五、无持有费）
X = {}
sched0 = schedule(SIG, 0)
for n, legs in CANDS.items():
    d, r, _, sw = run(legs, sched0, kappa=0.0005, fee=0.0)
    _, rb, _, _ = run(legs, sched0, kappa=0.0005, fee=0.0, mode="mix")
    X["X1-" + n] = {**stats(r, d), "B": stats(rb, d), "scoreVsH": score(stats(r, d), H_S),
                    "video": {"C": window_value(d, r, "2016-11-30", END), "B": window_value(d, rb, "2016-11-30", END),
                              "C2026": window_value(d, r, "2025-12-31", END)}}
# X2 回看长度
for lb in (2, 6, 12):
    s = schedule(signals(lb), 1)
    d, r, _, _ = run(CANDS["C1"], s)
    st = stats(r, d)
    X["X2-%d" % lb] = {**st, "scoreVsH": score(st, H_S)}
# X5
d, r, _, sw = run(CANDS["C1"], schedule(signals_x5(), 1))
st = stats(r, d)
X["X5"] = {**st, "scoreVsH": score(st, H_S), "switches": sw}

# X3 / X4 与危机回放：2007 起
A07 = CAL[min(k for k in SCHED if CAL[k] >= "2007-01-01")]
D07 = CAL[IDX[A07] + 1: IDX[END] + 1]
H07 = hold(R["csi_H00300"], a=A07, fee=0.0)


def stats07(r):
    return {"cagr": float(np.prod(1 + r) ** (T / len(r)) - 1), "mdd": mdd(r), "final": float(np.prod(1 + r))}


H07_S = stats07(H07)
for nm, gk in [("X3", "csi_H00918"), ("X4", "csi_H00905")]:
    legs = {"G": R[gk], "D": R["csi_H00922"]}
    d, r, _, sw = run(legs, SCHED, anchor=A07)
    _, rb, _, _ = run(legs, SCHED, anchor=A07, mode="mix")
    sc, sb = stats07(r), stats07(rb)
    X[nm] = {"C": sc, "B": sb, "H": H07_S, "from": A07, "scoreVsH": score(sc, H07_S), "scoreVsB": score(sc, sb)}

# 危机回放：成长腿 2010-07-01 以前用 H00905
spl = R["csi_H00905"].copy()
spl[IDX[ANCHOR] + 1:] = R["cni_399606"][IDX[ANCHOR] + 1:]
CRISIS = {"from": A07, "segments": {}}
crisis_runs = {}
for n, dk in [("C1", "csi_H00922"), ("C2", "csi_H20269")]:
    legs = {"G": spl, "D": R[dk]}
    d, r, _, _ = run(legs, SCHED, anchor=A07)
    _, rb, _, _ = run(legs, SCHED, anchor=A07, mode="mix")
    crisis_runs[n] = (d, r, rb)
    CRISIS[n] = {"C": stats07(r), "B": stats07(rb)}
CRISIS["H"] = H07_S
for seg, (a, b) in {"2008": ("2007-10-01", "2008-12-31"), "2015": ("2015-06-01", "2016-01-31"),
                    "2022": ("2021-12-01", "2024-01-31")}.items():
    row = {}
    for n, (d, r, rb) in crisis_runs.items():
        row[n] = mdd(sub(d, r, a, b)[1])
        row["B" + n[1]] = mdd(sub(d, rb, a, b)[1])
    row["H"] = mdd(sub(D07, H07, a, b)[1])
    for lab, x in [("G", hold(spl, a=A07)), ("D1", hold(R["csi_H00922"], a=A07)), ("D2", hold(R["csi_H20269"], a=A07))]:
        row[lab] = mdd(sub(D07, x, a, b)[1])
    CRISIS["segments"][seg] = row

# 反向信号
INV = {}
s_inv = schedule(signals(inverse=True), 1)
for n, legs in CANDS.items():
    d, r, _, _ = run(legs, s_inv)
    INV[n] = stats(r, d)

# 分段
SEGS = {}
for n in RES:
    d, r, rb = RES[n]["dates"], RES[n]["r"], RES[n]["rb"]
    SEGS[n] = {}
    for st in ("2015-01-05", "2020-01-02", "2023-01-03"):
        dd, x = sub(d, r, st)
        _, xb = sub(d, rb, st)
        _, xh = sub(H_DATES, H_R, st)
        SEGS[n][st] = {"C": {"cagr": cagr(x), "mdd": mdd(x)}, "B": {"cagr": cagr(xb), "mdd": mdd(xb)},
                       "H": {"cagr": cagr(xh), "mdd": mdd(xh)}}

# 信号历史与当前
SIGHIST = []
for j, i in enumerate(MONTH_ENDS):
    if i in SIG:
        v = ME_S[j - 2: j + 1]
        SIGHIST.append({"m": CAL[i], "s": ME_S[j], "mean3": round(sum(v) / 3, 6), "leg": SIG[i]})
CURRENT = SIGHIST[-1]

# 2026-12 以来
LAST = CAL[-1]
SINCE = {}
for n, legs in CANDS.items():
    d, r, _, _ = run(legs, SCHED, end=LAST)
    _, rb, _, _ = run(legs, SCHED, end=LAST, mode="mix")
    SINCE[n] = {"C": float(np.prod(1 + sub(d, r, "2026-12-01")[1]) - 1),
                "B": float(np.prod(1 + sub(d, rb, "2026-12-01")[1]) - 1)}
hh = R["csi_H00300"][IDX["2026-11-30"] + 1:]
SINCE["H"] = float(np.prod(1 + hh) - 1)
SINCE["to"] = LAST

# 月末净值（画图）
NAVS = {"dates": []}
me_set = set(CAL[i] for i in MONTH_ENDS)
dts = RES["C1"]["dates"]
pick = [k for k, d in enumerate(dts) if d in me_set]
NAVS["dates"] = [dts[k] for k in pick]
for n in RES:
    NAVS[n] = [float(x) for x in np.cumprod(1 + RES[n]["r"])[pick]]
    NAVS["B" + n[1]] = [float(x) for x in np.cumprod(1 + RES[n]["rb"])[pick]]
NAVS["H"] = [float(x) for x in np.cumprod(1 + H_R)[pick]]
for lab, key in [("G", "cni_399606"), ("D1", "csi_H00922"), ("D2", "csi_H20269")]:
    NAVS[lab] = [float(x) for x in np.cumprod(1 + hold(R[key]))[pick]]
NAVS["leg"] = [RES["C1"]["labels"][k] for k in pick]

out = {
    "id": "L-145", "anchor": ANCHOR, "end": END, "T": T, "nMain": N_MAIN,
    "H": H_S, "holds": legs_hold, "holm": {"raw": ps, "adj": adj},
    "candidates": {n: RES[n]["out"] for n in RES},
    "video": VIDEO, "explore": X, "crisis": CRISIS, "inverse": INV, "segments": SEGS,
    "signals": SIGHIST, "current": CURRENT, "since": SINCE, "navs": NAVS,
    "inputsSha": MAN["_file"]["inputs.json.gz_sha256"],
}
json.dump(out, open(os.path.join(HERE, "results.json"), "w"), ensure_ascii=False, indent=1)
for n in RES:
    o = RES[n]["out"]
    print(n, o["verdict"], o["failed"], "C %.2f%%/%.1f%%" % (100 * o["C"]["cagr"], 100 * o["C"]["mdd"]),
          "B %.2f%%/%.1f%%" % (100 * o["B"]["cagr"], 100 * o["B"]["mdd"]), "p", o["R3"])
print("H %.2f%%/%.1f%%" % (100 * H_S["cagr"], 100 * H_S["mdd"]), "current", CURRENT)
