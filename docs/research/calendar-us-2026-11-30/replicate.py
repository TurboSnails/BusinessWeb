#!/usr/bin/env python3
"""L-079 第二实现：只依据 SPEC.md，pandas / numpy 向量化重算关键数字，与 results.json 对照 → replication.json。

不 import common.py、run.py、modules.py；自己读原始文件、自己写引擎与危机段。
用法：research-py/.venv/bin/python -I docs/research/calendar-us-2026-11-30/replicate.py
"""
import hashlib
import io
import itertools
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
R = ROOT / "docs/research"
FF = R / "trend-1871-2026-11-26/inputs/ff-factors.json"
TI = R / "robustness-2026-11-25/inputs.json"
SH = ROOT / "data-raw/sp500-backtest/shiller.csv"
CP = R / "trend-1871-2026-11-26/inputs/cp.json"
for p, h in [(FF, "018909a8"), (TI, "701bfabf"), (SH, "b2f1189b"), (CP, "cf162594")]:
    if not hashlib.sha256(p.read_bytes()).hexdigest().startswith(h):
        raise SystemExit(f"SHA 不符 {p}")

ff = pd.DataFrame(json.loads(FF.read_text())["rows"], columns=["m", "x", "rf"]).set_index("m")
mkt_ff = (ff["x"] + ff["rf"]) / 100
rf_ff = ff["rf"] / 100
share = {"offense": 1.0, "lean-offense": 0.85, "neutral": 0.70, "lean-defense": 0.50, "defense": 0.30}
tier = pd.Series({r["d"]: share[r["pageFinal"]] for r in json.loads(TI.read_text())["realtime"]})
LAD = np.array([0.30, 0.50, 0.70, 0.85, 1.00])


def mrange(a, b):
    return pd.period_range(a, b, freq="M").strftime("%Y-%m").tolist()


def prev(m, k=1):
    return (pd.Period(m, "M") - k).strftime("%Y-%m")


def down(w):
    i = np.searchsorted(LAD, np.round(w, 6))
    return LAD[np.maximum(i - 1, 0)]


def up(w):
    i = np.searchsorted(LAD, np.round(w, 6))
    return LAD[np.minimum(i + 1, 4)]


def engine(W, r, c, cost=0.0005):
    """W: (k, n) 目标股票比例；r、c: (n,)。返回 (k, n) 净收益。"""
    W = np.atleast_2d(W)
    g = W * r + (1 - W) * c
    wd = W * (1 + r) / (1 + g)
    to = np.zeros_like(W)
    to[:, 1:] = 2 * np.abs(W[:, 1:] - wd[:, :-1])
    return g - cost * to


def cagr(x):
    return np.prod(1 + x, axis=-1) ** (12 / x.shape[-1]) - 1


def mdd(x):
    v = np.cumprod(1 + x, axis=-1)
    v = np.concatenate([np.ones(v.shape[:-1] + (1,)), v], axis=-1)
    return (v / np.maximum.accumulate(v, axis=-1) - 1).min(axis=-1)


def sharpe(x, c):
    e = x - c
    return e.mean(axis=-1) / e.std(axis=-1, ddof=1) * np.sqrt(12)


def st(x, c):
    return {"cagr": float(cagr(x)), "mdd": float(mdd(x)), "sharpe": float(sharpe(x, c))}


def segments(r, th=-0.15):
    v = np.concatenate([[1.0], np.cumprod(1 + r)])
    out, pk, i = [], 0, 1
    while i < len(v):
        if v[i] >= v[pk]:
            pk = i
            i += 1
            continue
        if v[i] / v[pk] - 1 <= th:
            j = i
            while j < len(v) and v[j] < v[pk]:
                j += 1
            tr = pk + 1 + int(np.argmin(v[pk + 1:j]))
            out.append((pk, tr))  # 净值下标：pk 为高点（0 = 起点之前），tr 为谷底
            if j >= len(v):
                break
            pk, i = j, j + 1
            continue
        i += 1
    return out


def closs(X, segs):
    V = np.concatenate([np.ones((X.shape[0], 1)), np.cumprod(1 + X, axis=1)], axis=1)
    return sum(V[:, q] / V[:, p] - 1 for p, q in segs)


months_of = lambda ms: np.array([int(m[5:]) for m in ms])
COMBOS = list(itertools.combinations(range(1, 13), 6))
SUM, WIN = (5, 6, 7, 8, 9, 10), (11, 12, 1, 2, 3, 4)
out = {}

# ---------------- 主窗口
ms = mrange("1973-02", "2026-09")
r, c = mkt_ff[ms].values, rf_ff[ms].values
w = tier[[prev(m) for m in ms]].values
mo = months_of(ms)
inS = np.isin(mo, SUM)
inW = np.isin(mo, WIN)
WB = w
WC1 = np.where(inS, down(w), w)
WC2 = np.where(inW, up(w), w)
k = WC1.mean() / WB.mean()
series = {"B": engine(WB, r, c)[0], "C1": engine(WC1, r, c)[0], "C2": engine(WC2, r, c)[0], "K1": engine(k * WB, r, c)[0], "H": r}
main = {n: st(x, c) for n, x in series.items()}
for hn, (a, b) in {"h1": ("1973-02", "1999-11"), "h2": ("1999-12", "2026-09")}.items():
    sl = slice(ms.index(a), ms.index(b) + 1)
    for n, W in [("B", WB), ("C1", WC1), ("C2", WC2)]:
        main[f"{hn}_{n}"] = st(engine(W[sl], r[sl], c[sl])[0], c[sl])
segs = segments(r)
main["segments"] = [[None if p == 0 else ms[p - 1], ms[q - 1]] for p, q in segs]
mem = np.array([[m in S for m in mo] for S in COMBOS])
P1 = closs(engine(np.where(mem, down(w)[None, :], w[None, :]), r, c), segs)
P2 = cagr(engine(np.where(mem, up(w)[None, :], w[None, :]), r, c))
ia = COMBOS.index(SUM)
iw = COMBOS.index(tuple(sorted(WIN)))
main["p_C1"] = float(np.sum(P1 >= P1[ia] - 1e-15) / 924)
main["p_C2"] = float(np.sum(P2 >= P2[iw] - 1e-15) / 924)
out["main"] = main

# ---------------- 独立段
sh = pd.read_csv(SH, dtype={"date": str}).set_index("date")
cp = pd.Series(dict(json.loads(CP.read_text())["rows"]))
ma = mrange("1871-02", "1926-06")
rA = ((sh.loc[ma, "P"].values + sh.loc[ma, "D"].values / 12) / sh.loc[[prev(m) for m in ma], "P"].values) - 1
cA = (0.886 * cp[ma].values - 0.4) / 1200
mb = mrange("1926-07", "1972-12")
msI = ma + mb
rI = np.concatenate([rA, mkt_ff[mb].values])
cI = np.concatenate([cA, rf_ff[mb].values])
moI = months_of(msI)
frz = np.isin(msI, ["1914-09", "1914-10", "1914-11", "1914-12"])
i08 = msI.index("1914-08")


def indep_w(S, hi):
    x = np.where(np.isin(moI, S), hi, 0.85)
    return np.where(frz, x[i08], x)


WI = {"B0": np.full(len(msI), 0.85), "C1": indep_w(SUM, 0.70), "C2": indep_w(WIN, 1.00), "K1": np.full(len(msI), 0.775)}
ind = {n: st(engine(W, rI, cI)[0], cI) for n, W in WI.items()}
ind["H"] = st(rI, cI)
for hn, (a, b) in {"ia": ("1871-02", "1926-06"), "ib": ("1926-07", "1972-12")}.items():
    sl = slice(msI.index(a), msI.index(b) + 1)
    for n in ("B0", "C1", "C2"):
        ind[f"{hn}_{n}"] = st(engine(WI[n][sl], rI[sl], cI[sl])[0], cI[sl])
segsI = segments(rI)
ind["segments"] = [[None if p == 0 else msI[p - 1], msI[q - 1]] for p, q in segsI]
memI = np.array([[m in S for m in moI] for S in COMBOS])
WD = np.where(memI, 0.70, 0.85)
WU = np.where(memI, 1.00, 0.85)
WD = np.where(frz[None, :], WD[:, [i08]], WD)
WU = np.where(frz[None, :], WU[:, [i08]], WU)
Q1 = closs(engine(WD, rI, cI), segsI)
Q2 = cagr(engine(WU, rI, cI))
ind["p_C1"] = float(np.sum(Q1 >= Q1[ia] - 1e-15) / 924)
ind["p_C2"] = float(np.sum(Q2 >= Q2[iw] - 1e-15) / 924)
out["indep"] = ind

# ---------------- 对照主实现
res = json.loads((HERE / "results.json").read_text())
pairs = []
M, I = res["main"], res["indep"]
for n, ref in [("B", M["B"]), ("H", M["H"]), ("C1", M["C1"]["stats"]), ("C2", M["C2"]["stats"]), ("K1", M["C1"]["K1"]["stats"])]:
    for kk in ("cagr", "mdd", "sharpe"):
        pairs.append((f"main.{n}.{kk}", main[n][kk], ref[kk]))
for hn in ("h1", "h2"):
    for n in ("C1", "C2"):
        for kk in ("cagr", "mdd"):
            pairs.append((f"main.{hn}.{n}.{kk}", main[f"{hn}_{n}"][kk], M[n]["halves"][hn]["C"][kk]))
            pairs.append((f"main.{hn}.B({n}).{kk}", main[f"{hn}_B"][kk], M[n]["halves"][hn]["B"][kk]))
for n, ref in [("B0", I["B"]), ("H", I["H"]), ("C1", I["C1"]["stats"]), ("C2", I["C2"]["stats"]), ("K1", I["C1"]["K1"]["stats"])]:
    for kk in ("cagr", "mdd", "sharpe"):
        pairs.append((f"indep.{n}.{kk}", ind[n][kk], ref[kk]))
for hn in ("ia", "ib"):
    for n in ("C1", "C2"):
        for kk in ("cagr", "mdd"):
            pairs.append((f"indep.{hn}.{n}.{kk}", ind[f"{hn}_{n}"][kk], I[n]["halves"][hn]["C"][kk]))
            pairs.append((f"indep.{hn}.B0({n}).{kk}", ind[f"{hn}_B0"][kk], I[n]["halves"][hn]["B"][kk]))
maxdiff = max(abs(a - b) for _, a, b in pairs)
exact = {
    "main.p_C1": main["p_C1"] == M["C1"]["placebo"]["p"], "main.p_C2": main["p_C2"] == M["C2"]["placebo"]["p"],
    "indep.p_C1": ind["p_C1"] == I["C1"]["placebo"]["p"], "indep.p_C2": ind["p_C2"] == I["C2"]["placebo"]["p"],
    "main.segments": main["segments"] == M["segments"], "indep.segments": ind["segments"] == I["segments"],
}
ok = maxdiff <= 1e-8 and all(exact.values())
rep = {"ok": ok, "maxDiff": maxdiff, "n": len(pairs), "exact": exact,
       "worst": max(pairs, key=lambda x: abs(x[1] - x[2]))[0],
       "p": {"main": [main["p_C1"], main["p_C2"]], "indep": [ind["p_C1"], ind["p_C2"]]}}
(HERE / "replication.json").write_text(json.dumps(rep, ensure_ascii=False, indent=1) + "\n")
print(json.dumps(rep, ensure_ascii=False, indent=1))
