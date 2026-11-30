#!/usr/bin/env python3
"""L-090 第二实现：只依据 SPEC，独立读原始文件、独立构造变量与引擎（不 import common / run / modules）。

- 变量用 pandas shift / rolling 构造；递归 OLS 用 numpy.linalg.lstsq 逐月重估（主实现用累加和闭式解）。
- 组合引擎向量化：换手 = 2 × |e(t) − 上月漂移后股票权重|。
- 输出 replication.json，并与 results.json 逐项比较（差 ≤ 1e-8、p 值相同才算一致）。
"""
from __future__ import annotations

import hashlib
import json
import math
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
RR = HERE.parents[0]
CSV = HERE / "inputs/gw-monthly-2025.csv"
FFP = RR / "trend-1871-2026-11-26/inputs/ff-factors.json"
TIP = RR / "robustness-2026-11-25/inputs.json"
for p, h in ((CSV, "e1b203c0919f2bf6a339fff3f24e57bcf6e4ae30db0cfd3ef027c3f275b4443f"),
             (FFP, "018909a848fe11e6439f7799e2b4d989783f92b763de06d8191be288a2a629e8"),
             (TIP, "701bfabf4fdd329964304a5f1f6a0504ef2ea4bce2e956a7fd5fb57c3c1e7d41")):
    if hashlib.sha256(p.read_bytes()).hexdigest() != h:
        raise SystemExit(f"SHA 不符 {p}")

df = pd.read_csv(CSV)
df.index = pd.PeriodIndex(df["month"], freq="M")
# 预测月 2026-01 需要一行空位
df = df.reindex(pd.period_range(df.index[0], "2026-01", freq="M"))
y = np.log1p(df["CRSP_SPvw"]) - np.log1p(df["Rfree"])

P = df["Index"]
D3, E3 = df["D12"].shift(3), df["E12"].shift(3)
Z = pd.DataFrame(index=df.index)
Z["dp"] = np.log(D3) - np.log(P)
Z["dy"] = np.log(D3) - np.log(P.shift(1))
Z["ep"] = np.log(E3) - np.log(P)
Z["de"] = np.log(D3) - np.log(E3)
Z["svar"] = df["svar"]
Z["bm"] = df["b/m"].shift(1)
Z["ntis"] = df["ntis"].shift(1)
Z["tbl"] = df["tbl"]
Z["lty"] = df["lty"]
Z["ltr"] = df["ltr"]
Z["tms"] = df["lty"] - df["tbl"]
Z["dfy"] = df["BAA"] - df["AAA"]
Z["dfr"] = df["corpr"] - df["ltr"]
Z["infl"] = df["infl"].shift(1)
for s in (1, 2, 3):
    for L in (9, 12):
        Z[f"ma_{s}_{L}"] = (P.rolling(s).mean() >= P.rolling(L).mean()).astype(float).where(P.rolling(L).mean().notna())
Z["mom_9"] = (P >= P.shift(9)).astype(float).where(P.shift(9).notna())
Z["mom_12"] = (P >= P.shift(12)).astype(float).where(P.shift(12).notna())
VARS = list(Z.columns)
SIGN = dict(dp=1, dy=1, ep=1, de=1, svar=1, bm=1, ntis=-1, tbl=-1, lty=-1, ltr=1, tms=1, dfy=1, dfr=1, infl=-1)
SIGN.update({v: 1 for v in VARS if v.startswith(("ma_", "mom_"))})
assert len(VARS) == 22

FIT0 = pd.Period("1927-02", "M")
TS = pd.period_range(FIT0 + 1, "2026-01", freq="M")
yv = y.to_numpy()
pos = {p: i for i, p in enumerate(df.index)}
i0 = pos[FIT0]
HM = pd.Series({t: float(np.mean(yv[i0:pos[t]])) for t in TS})
Uf, CTf = {}, {}
for v in VARS:
    xv = Z[v].shift(1).to_numpy()  # 与 y[s] 配对的是 x[s−1]
    xcur = Z[v].to_numpy()
    fu, fc = {}, {}
    for t in TS:
        j = pos[t]
        A = np.column_stack([np.ones(j - i0), xv[i0:j]])
        a, b = np.linalg.lstsq(A, yv[i0:j], rcond=None)[0]
        f = a + b * xcur[j - 1]
        fu[t] = f
        g = HM[t] if b * SIGN[v] < 0 else f
        fc[t] = max(g, 0.0)
    Uf[v], CTf[v] = pd.Series(fu), pd.Series(fc)
U = pd.DataFrame(Uf)
CT = pd.DataFrame(CTf)
POOL = CT.mean(axis=1)
D = POOL - HM


def r2(f, a, b):
    idx = pd.period_range(a, b, freq="M")
    yy = y.loc[idx].to_numpy()
    return 1 - float(((yy - f.loc[idx].to_numpy()) ** 2).sum() / ((yy - HM.loc[idx].to_numpy()) ** 2).sum())


r2tab = {v: {"u_all": r2(U[v], "1950-01", "2025-12"), "ct_all": r2(CT[v], "1950-01", "2025-12"),
             "u_p3": r2(U[v], "2015-01", "2025-12"), "ct_p3": r2(CT[v], "2015-01", "2025-12")} for v in VARS}
r2pool = {k: r2(POOL, a, b) for k, (a, b) in {"P1": ("1950-01", "1999-12"), "P2": ("2000-01", "2014-12"),
                                              "P3": ("2015-01", "2025-12"), "ALL": ("1950-01", "2025-12")}.items()}

# ---------------------------------------------------------------- 组合
ff = json.loads(FFP.read_text())
MKT = pd.Series({pd.Period(m, "M"): (x + rf) / 100 for m, x, rf in ff["rows"]})
RF = pd.Series({pd.Period(m, "M"): rf / 100 for m, x, rf in ff["rows"]})
SH = {"offense": 1.0, "lean-offense": 0.85, "neutral": 0.70, "lean-defense": 0.50, "defense": 0.30}
LAD = ["defense", "lean-defense", "neutral", "lean-offense", "offense"]
TR = pd.Series({pd.Period(r["d"], "M"): LAD.index(r["pageFinal"]) for r in json.loads(TIP.read_text())["realtime"]})
MAIN = pd.period_range("1973-02", "2026-01", freq="M")
rank1 = TR.shift(1, freq="M").reindex(MAIN).to_numpy()  # 收益月 t 用 t−1 档位
SHV = np.array([SH[k] for k in LAD])
Dm = D.reindex(MAIN).to_numpy()
Dl = D.shift(1).reindex(MAIN).to_numpy()  # 晚一期：D(t−1)
mk, rf = MKT.reindex(MAIN).to_numpy(), RF.reindex(MAIN).to_numpy()


def eq(ind_down=None, ind_up=None):
    r = rank1.copy()
    if ind_down is not None:
        r = np.where(ind_down, np.maximum(r - 1, 0), r)
    if ind_up is not None:
        r = np.where(ind_up, np.minimum(r + 1, 4), r)
    return SHV[r.astype(int)]


def engine(e, sl=slice(None), cost=0.0005):
    e, m, f = e[sl], mk[sl], rf[sl]
    g = e * m + (1 - e) * f
    drift = e * (1 + m) / (1 + g)
    to = np.concatenate([[0.0], 2 * np.abs(e[1:] - drift[:-1])])
    return g - cost * to, f


def st(r, f):
    w = np.cumprod(1 + r)
    peak = np.maximum.accumulate(np.concatenate([[1.0], w]))[1:]
    ex = r - f
    return {"cagr": float(w[-1] ** (12 / len(r)) - 1), "mdd": float(min(0.0, (w / peak - 1).min())),
            "sharpe": float(ex.mean() / ex.std(ddof=1) * math.sqrt(12))}


def win(a, b):
    return slice(MAIN.get_loc(pd.Period(a, "M")), MAIN.get_loc(pd.Period(b, "M")) + 1)


W = {"main": slice(None), "h1": win("1973-02", "1999-07"), "h2": win("1999-08", "2026-01"), "since2015": win("2015-01", "2026-01")}
E = {"B": eq(), "C1": eq(ind_down=Dm < 0), "C2": eq(ind_up=Dm > 0)}
rep = {k: {c: st(*engine(e, sl)) for c, e in E.items()} for k, sl in W.items()}
rep["late"] = {"C1": st(*engine(eq(ind_down=Dl < 0))), "C2": st(*engine(eq(ind_up=Dl > 0)))}
rep["cost2"] = {c: st(*engine(e, cost=0.001)) for c, e in E.items()}

# 危机段（持有大盘净值、回撤 ≤ −15%）与合并损失
V = np.concatenate([[1.0], np.cumprod(1 + mk)])
segs, pk, i = [], 0, 0
while i < len(V) - 1:
    i += 1
    if V[i] >= V[pk]:
        pk = i
        continue
    if V[i] / V[pk] - 1 <= -0.15:
        j, trough = i, i
        while j < len(V) and V[j] < V[pk]:
            if V[j] < V[trough]:
                trough = j
            j += 1
        segs.append((pk, trough))
        if j >= len(V):
            break
        pk, i = j, j


def cl(r):
    v = np.concatenate([[1.0], np.cumprod(1 + r)])
    return float(sum(v[q] / v[p] - 1 for p, q in segs))


N = len(MAIN)
I1, I2 = Dm < 0, Dm > 0
cl_act = cl(engine(E["C1"])[0])
cg_act = st(*engine(E["C2"]))["cagr"]
c1s, c2s = [], []
for tau in range(12, N - 11):
    c1s.append(cl(engine(eq(ind_down=np.roll(I1, tau)))[0]))
    c2s.append(st(*engine(eq(ind_up=np.roll(I2, tau))))["cagr"])
p1 = (1 + sum(x >= cl_act - 1e-15 for x in c1s)) / (1 + len(c1s))
p2 = (1 + sum(x >= cg_act - 1e-15 for x in c2s)) / (1 + len(c2s))
rep["placebo"] = {"C1": p1, "C2": p2, "shifts": len(c1s), "segments": [(str(MAIN[p - 1]) if p else None, str(MAIN[q - 1])) for p, q in segs]}
rep["r2"] = r2tab
rep["r2pool"] = r2pool

# ---------------------------------------------------------------- 与主实现比较
res = json.loads((HERE / "results.json").read_text())
diffs = []
for k in W:
    for c in ("B", "C1", "C2"):
        for m in ("cagr", "mdd", "sharpe"):
            diffs.append(abs(rep[k][c][m] - res["main"][c][k][m]))
for c in ("C1", "C2"):
    for m in ("cagr", "mdd", "sharpe"):
        diffs.append(abs(rep["late"][c][m] - res["gateDetail"]["late"][c][m]))
for c in ("B", "C1", "C2"):
    for m in ("cagr", "mdd"):
        diffs.append(abs(rep["cost2"][c][m] - res["gateDetail"]["cost2"][c][m]))
for v in VARS:
    dv = res["describe"]["vars"][v]
    diffs += [abs(r2tab[v]["u_all"] - dv["u"]["ALL"]["r2"]), abs(r2tab[v]["ct_all"] - dv["ct"]["ALL"]["r2"]),
              abs(r2tab[v]["u_p3"] - dv["u"]["P3"]["r2"]), abs(r2tab[v]["ct_p3"] - dv["ct"]["P3"]["r2"])]
for k in r2pool:
    diffs.append(abs(r2pool[k] - res["describe"]["pools"]["POOL"][k]["r2"]))
pl = res["gateDetail"]["placebo"]
p_same = (abs(p1 - pl["C1"]["p"]) < 1e-12) and (abs(p2 - pl["C2"]["p"]) < 1e-12)
seg_main = [(c["peak"], c["trough"]) for c in res["crisis"]]
seg_same = [tuple(s) for s in rep["placebo"]["segments"]] == [tuple(s) for s in seg_main]
out = {"maxDiff": max(diffs), "nCompared": len(diffs), "placeboSame": p_same, "segmentsSame": seg_same,
       "ok": bool(max(diffs) <= 1e-8 and p_same and seg_same), "replica": rep}
(HERE / "replication.json").write_text(json.dumps(out, ensure_ascii=False, indent=1, default=str) + "\n")
print(json.dumps({k: out[k] for k in ("maxDiff", "nCompared", "placeboSame", "segmentsSame", "ok")}))
