#!/usr/bin/env python3
"""L-115 第二实现：只依据 SPEC.md 独立重写（不 import common.py / run.py / modules.py）。

自己读两个原始文件、自己写 v2.2 分档（表驱动）、缓冲带、组合引擎（numpy 向量 + 漂移循环）、危机段与安慰剂，
与 results.json 对比确定性统计量（容差 1e-8）与 R3 p 值（自己的随机数，|差| ≤ 0.02 且结论一致）。
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import numpy as np

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
RES = HERE.parents[0]
ff = json.loads((RES / "trend-1871-2026-11-26/inputs/ff-factors.json").read_text())
rt = json.loads((RES / "robustness-2026-11-25/inputs.json").read_text())["realtime"]
main = json.loads((HERE / "results.json").read_text())

ret = {m: ((x + rf) / 100, rf / 100) for m, x, rf in ff["rows"]}
LADDER = np.array([1.0, 0.85, 0.70, 0.50, 0.30])
ORDER = ["offense", "lean-offense", "neutral", "lean-defense", "defense"]


def rnd(x):
    return math.floor(x * 1e10 + 0.5) / 1e10


def ge(a, b): return a >= b
def le(a, b): return a <= b
def gt(a, b): return a > b
def lt(a, b): return a < b


# 每个分项：[(分数, [[(字段, 比较, 界或(字段, 偏移))...] 任一组...])]；顺序即优先级
def s3(bad, cau, good):
    out = [] if bad is None else [(-2, [[("value",) + bad]])]
    return out + [(-1, [[("value",) + cau]]), (1, [[("value",) + good]])]


SPECS = {
    "sahm": ("g", s3((ge, .5), (ge, .3), (lt, .2))), "claims": ("g", s3((ge, 30), (ge, 15), (le, 5))),
    "payrolls": ("g", s3((lt, 0), (lt, .05), (gt, .12))), "indpro": ("g", s3(None, (lt, -2), (gt, 2))),
    "hours": ("g", s3(None, (le, -.5), (ge, .3))),
    "baaLevel": ("c", s3((ge, 90), (ge, 75), (le, 35))), "baaChange": ("c", s3((ge, .4), (ge, .2), (le, -.15))),
    "nfciCredit": ("c", [(-2, [[("value", gt, .75)]]), (-1, [[("value", gt, .25)], [("delta", ge, .25)]]),
                         (1, [[("value", lt, -.5), ("delta", le, 0)]])]),
    "fedPath": ("l", [(-2, [[("value", ge, 3)]]), (-1, [[("value", ge, 1.5)]]), (1, [[("delta6", le, -.5)]])]),
    "curve": ("l", [(-1, [[("value", lt, 0)], [("inverted12", "is", True)]]),
                    (1, [[("value", gt, 1), ("inverted24", "is", False)]])]),
    "nfci": ("l", [(-2, [[("value", gt, 0)]]), (-1, [[("value", gt, -.3), ("delta", gt, .15)]]),
                   (1, [[("value", lt, -.4), ("delta", le, 0)]])]),
    "realRate": ("l", s3(None, (gt, 2), (lt, 0))),
    "corePce": ("i", [(-2, [[("yoy", ge, 4), ("value", ge, ("yoy", 0))]]),
                      (-1, [[("value", ge, 3.5)], [("yoy", ge, 3), ("value", gt, ("yoy", .3))]]),
                      (1, [[("value", le, 2.5), ("value", le, ("yoy", 0))]])]),
}
W = {"g": .35, "c": .30, "l": .20, "i": .15}


def comp_score(rules, rd):
    if not rd or not isinstance(rd.get("value"), (int, float)):
        return None
    for sc, groups in rules:
        res = []
        for grp in groups:
            r = []
            for fld, op, bd in grp:
                lv = rd.get(fld)
                rv = (None if rd.get(bd[0]) is None else rnd(rd[bd[0]] + bd[1])) if isinstance(bd, tuple) else bd
                if lv is None or rv is None:
                    r.append(None)
                elif op == "is":
                    r.append(lv == rv)
                else:
                    r.append(op(lv, rv))
            res.append(r)
        if any(all(x is True for x in r) for r in res):
            return sc
        if any(False not in r and None in r for r in res):
            return None
    return 0


def tier_of(R):
    return 0 if R >= .5 else 1 if R >= .15 else 4 if R <= -.75 else 3 if R <= -.25 else 2


def decompose(row):
    sc = {k: comp_score(rules, row["components"].get(k)) for k, (p, rules) in SPECS.items()}
    pil = {}
    for p in W:
        vals = [sc[k] for k, (q, _) in SPECS.items() if q == p]
        kn = [v for v in vals if v is not None]
        pil[p] = sum(kn) / len(kn) if kn and len(kn) * 2 >= len(vals) else None
    if pil["g"] is None or pil["c"] is None:
        R = None
    else:
        kw = sum(W[p] for p in W if pil[p] is not None)
        R = rnd(sum(W[p] / kw * pil[p] for p in W if pil[p] is not None))
    return R, pil, sc, row.get("below"), (row["components"].get("nfciCredit") or {}).get("delta")


def layers(base, pil, sc, below, cd):
    if base is None:
        return None
    reg = base
    if pil["g"] is not None and pil["c"] is not None and pil["g"] <= -1.25 and pil["c"] <= -.75:
        reg = max(reg, 4)
    if pil["c"] is not None and pil["c"] <= -1.25:
        reg = max(reg, 3)
    if sc["sahm"] == -2:
        reg = max(reg, 3)
    if pil["i"] == -2 and pil["l"] is not None and pil["l"] <= -1:
        reg = max(reg, 2)
    tac = min(4, reg + (below is True))
    ok = tac >= 3 and below is False and isinstance(sc["baaChange"], (int, float)) and sc["baaChange"] >= 0 \
        and isinstance(cd, (int, float)) and cd <= 0
    return tac - 1 if ok else tac


D = [decompose(r) for r in rt]
SIG = [r["d"] for r in rt]
raw = [None if x[0] is None else tier_of(x[0]) for x in D]
assert all(ORDER[layers(raw[i], *D[i][1:])] == rt[i]["pageFinal"] for i in range(len(rt))), "pageFinal 复现失败"

buf, prev = [], None
for (R, *_), in zip(D):
    if R is None:
        buf.append(None)
        continue
    if prev is None:
        nb = tier_of(R)
    else:
        dn, upc = tier_of(rnd(R + .1)), tier_of(rnd(R - .1))
        nb = dn if dn > prev else upc if upc < prev else prev
    buf.append(nb)
    prev = nb
finB = [layers(raw[i], *D[i][1:]) for i in range(len(rt))]
finC = [layers(buf[i], *D[i][1:]) for i in range(len(rt))]


def ym_add(m, k):
    y, mo = int(m[:4]), int(m[5:])
    n = y * 12 + mo - 1 + k
    return f"{n // 12:04d}-{n % 12 + 1:02d}"


MS = []
m = "1973-02"
while m <= "2026-09":
    MS.append(m)
    m = ym_add(m, 1)
IDX = {d: i for i, d in enumerate(SIG)}
mk = np.array([ret[t][0] for t in MS])
rf = np.array([ret[t][1] for t in MS])


def weights(fin, lag=1, scale=1.0):
    out = []
    for t in MS:
        s = ym_add(t, -lag)
        if s not in IDX:
            s = ym_add(t, -1)
        out.append(min(1.0, scale * LADDER[fin[IDX[s]]]))
    return np.array(out)


def engine(w, cost=0.0005):
    gross = w * mk + (1 - w) * rf
    net = gross.copy()
    for i in range(1, len(w)):
        V = 1 + gross[i - 1]
        dm, dc = w[i - 1] * (1 + mk[i - 1]) / V, (1 - w[i - 1]) * (1 + rf[i - 1]) / V
        net[i] = gross[i] - cost * (abs(w[i] - dm) + abs((1 - w[i]) - dc))
    return net


def metrics(r, sl=slice(None)):
    x, f = r[sl], rf[sl]
    nav = np.cumprod(1 + x)
    peak = np.maximum.accumulate(np.concatenate([[1.0], nav]))[1:]
    ex = x - f
    return {"cagr": nav[-1] ** (12 / len(x)) - 1, "mdd": float(min(0, (nav / peak - 1).min())),
            "sharpe": float(ex.mean() / ex.std(ddof=1) * math.sqrt(12))}


def win(a, b):
    return slice(MS.index(a), MS.index(b) + 1)


wB, wC = weights(finB), weights(finC)
rB, rC = engine(wB), engine(wC)
k = wC.mean() / wB.mean()
rK = engine(weights(finB, scale=k))
rH = mk.copy()

mine = {}
for nm, r in (("B", rB), ("C1", rC), ("K1", rK), ("H", rH)):
    for wn, sl in (("full", slice(None)), ("h1", win("1973-02", "1999-11")), ("h2", win("1999-12", "2026-09")),
                   ("r2015", win("2015-01", "2026-09"))):
        for key, v in metrics(r, sl).items():
            mine[f"{nm}.{wn}.{key}"] = v
l2B, l2C = engine(weights(finB, 2)), engine(weights(finC, 2))
c2B, c2C = engine(wB, 0.001), engine(wC, 0.001)
mine["R2.dMdd"] = metrics(l2C)["mdd"] - metrics(l2B)["mdd"]
mine["R2.dCagr"] = metrics(l2C)["cagr"] - metrics(l2B)["cagr"]
mine["R5.dMdd"] = metrics(c2C)["mdd"] - metrics(c2B)["mdd"]
mine["R5.dCagr"] = metrics(c2C)["cagr"] - metrics(c2B)["cagr"]

# 危机段（持有大盘净值，回撤 ≤ −15%）
navH = np.concatenate([[1.0], np.cumprod(1 + rH)])
segs, pk, i = [], 0, 0
while i < len(navH) - 1:
    i += 1
    if navH[i] >= navH[pk]:
        pk = i
        continue
    if navH[i] / navH[pk] - 1 <= -0.15:
        j, tr = i, i
        while j < len(navH) and navH[j] < navH[pk]:
            if navH[j] < navH[tr]:
                tr = j
            j += 1
        segs.append((pk, tr))
        if j >= len(navH):
            break
        pk, i = j, j


def seg_loss(r):
    nav = np.concatenate([[1.0], np.cumprod(1 + r)])
    return np.array([nav[q] / nav[p] - 1 for p, q in segs])


lB, lC = seg_loss(rB), seg_loss(rC)
bi = int(np.argmax(lC - lB))
keep = np.ones(len(MS), bool)
keep[segs[bi][0]:segs[bi][1]] = False  # 收益月下标 p … q−1 对应净值点 p+1 … q
x4C, x4B = rC[keep], rB[keep]


def mdd_of(x):
    nav = np.cumprod(1 + x)
    return float(min(0, (nav / np.maximum.accumulate(np.concatenate([[1.0], nav]))[1:] - 1).min()))


mine["R4.dMdd"] = mdd_of(x4C) - mdd_of(x4B)
seg_months = [(None if p == 0 else MS[p - 1], MS[q - 1]) for p, q in segs]

# R3：自己的随机数
rawA = np.array([-1 if v is None else v for v in raw])
bufA = np.array([-1 if v is None else v for v in buf])
diff = (rawA != bufA) & (rawA >= 0) & (bufA >= 0)
runs = []
i = 0
while i < len(diff):
    if diff[i]:
        j = i
        while j < len(diff) and diff[j]:
            j += 1
        runs.append(j - i)
        i = j
    else:
        i += 1
ev = [i for i in range(1, len(raw)) if raw[i] is not None and raw[i - 1] is not None and raw[i] != raw[i - 1]]
CLc = float(lC.sum())
gen = np.random.default_rng(115)
cnt = 0
N = 2000
for _ in range(N):
    ch = np.sort(gen.choice(ev, size=len(runs), replace=False))
    ls = gen.permutation(runs)
    p = list(raw)
    for e, L in zip(ch, ls):
        h = p[e - 1]
        for t in range(e, min(e + L, len(p))):
            p[t] = h
    fp = [layers(p[i], *D[i][1:]) for i in range(len(p))]
    cnt += float(seg_loss(engine(weights(fp))).sum()) >= CLc
p3 = (1 + cnt) / (N + 1)

# ---------------------------------------------------------------- 对比
F, Wn, G = main["full"], main["windows"], main["gates"]
ref = {}
for nm in ("B", "C1", "K1", "H"):
    for key in ("cagr", "mdd", "sharpe"):
        ref[f"{nm}.full.{key}"] = F[nm][key]
for wn in ("h1", "h2", "r2015"):
    for nm in ("B", "C1", "H"):
        for key in ("cagr", "mdd", "sharpe"):
            ref[f"{nm}.{wn}.{key}"] = Wn[wn][nm][key]
for key in ("dMdd", "dCagr"):
    ref[f"R2.{key}"] = G["R2"][key]
    ref[f"R5.{key}"] = G["R5"][key]
ref["R4.dMdd"] = G["R4"]["dMdd"]
diffs = {kk: abs(mine[kk] - v) for kk, v in ref.items()}
worst = max(diffs.values())
seg_ok = seg_months == [(s["peak"], s["trough"]) for s in main["segments"]]
p_ok = abs(p3 - main["placebo"]["p"]) <= 0.02 and (p3 <= 0.05) == (main["placebo"]["p"] <= 0.05)
ok = worst <= 1e-8 and seg_ok and p_ok
out = {"compared": len(diffs), "maxAbsDiff": worst, "segmentsMatch": seg_ok, "p3_mine": p3,
       "p3_main": main["placebo"]["p"], "runs": len(runs), "events": len(ev), "pageFinalReproduced": 646, "ok": ok}
(HERE / "replication.json").write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
print(json.dumps(out, ensure_ascii=False))
if not ok:
    raise SystemExit("第二实现不一致")
