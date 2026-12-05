#!/usr/bin/env python3
"""L-132 第二实现：只依据 SPEC 与原始输入独立重算（pandas / numpy），不 import run.py、common.py 或 modules.py。

重算：B / C1 / C2 主窗口、两半、晚一期、成本翻倍、2015 年起、D3、R3（C2 循环平移；C1 随机行业 1000 条）、R4、X5、X8。
输出 replication.json，并与 results.json 逐项比对（最大差）。
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
R = ROOT / "docs/research"
END = "2026-09"
SHARE = {"offense": 1.0, "lean-offense": 0.85, "neutral": 0.70, "lean-defense": 0.50, "defense": 0.30}
SECT = ["NoDur", "Durbl", "Manuf", "Enrgy", "Chems", "BusEq", "Telcm", "Utils", "Shops", "Hlth", "Money"]

ff = json.loads((R / "trend-1871-2026-11-26/inputs/ff-factors.json").read_text())["rows"]
MKT = pd.Series({m: (x + rf) / 100 for m, x, rf in ff})
RF = pd.Series({m: rf / 100 for m, x, rf in ff})
TIER = {r["d"]: r["pageFinal"] for r in json.loads((R / "robustness-2026-11-25/inputs.json").read_text())["realtime"]}
per = pd.period_range("1900-01", "2030-12", freq="M")
MON = [str(p) for p in per]
IDX = {m: i for i, m in enumerate(MON)}


def sh(m, k):
    return MON[IDX[m] + k]


def mrange(a, b):
    return MON[IDX[a]:IDX[b] + 1]


def w(t, lag=1):
    return SHARE[TIER[sh(t, -lag)]]


# ---------------------------------------------------------------- 统计
def stats(r, ms):
    x = np.array([r[t] for t in ms])
    nav = np.cumprod(1 + x)
    pk = np.maximum.accumulate(np.concatenate([[1.0], nav]))[1:]
    ex = x - RF.loc[ms].to_numpy()
    return {"cagr": float(nav[-1] ** (12 / len(x)) - 1), "mdd": float(min(0.0, (nav / pk - 1).min())),
            "vol": float(x.std(ddof=1) * np.sqrt(12)), "sharpe": float(ex.mean() / ex.std(ddof=1) * np.sqrt(12))}


def mdd_list(x):
    nav = np.cumprod(1 + np.asarray(x))
    pk = np.maximum.accumulate(np.concatenate([[1.0], nav]))[1:]
    return float(min(0.0, (nav / pk - 1).min()))


def portfolio(ms, weights, rets, cost):
    """weights(t) → dict；rets[k][t]。每月调回，成本 = cost × Σ|目标 − 漂移后|。"""
    out, prev = {}, None
    for t in ms:
        wt = {k: v for k, v in weights(t).items() if v != 0}
        rr = {k: rets[k][t] for k in wt}
        g = sum(wt[k] * rr[k] for k in wt)
        to = 0.0 if prev is None else sum(abs(wt.get(k, 0) - prev.get(k, 0)) for k in set(wt) | set(prev))
        out[t] = g - cost * to
        prev = {k: wt[k] * (1 + rr[k]) / (1 + g) for k in wt}
    return out


# ---------------------------------------------------------------- 行业 LV
ind = json.loads((R / "defensive-tilt-2026-11-26/inputs/industry.json").read_text())
IR = pd.DataFrame({d: [np.nan if v is None else v / 100 for v in r] for d, r in ind["returns"]}).T  # 行 = 月
IRA = {m: IR.loc[m].to_numpy() for m in IR.index}  # 逐月数组（只为提速）


def elig(t):
    rows = [sh(t, -1 - k) for k in range(36)]
    H = IR.loc[rows]
    ok = [i for i in range(H.shape[1]) if H.iloc[:, i].notna().all()]
    vol = H.iloc[:, ok].std(ddof=1).to_numpy()
    return ok, vol


ELIG = {}


def members(t):
    if t not in ELIG:
        ELIG[t] = elig(t)
    ok, vol = ELIG[t]
    order = sorted(range(len(ok)), key=lambda j: (vol[j], ok[j]))
    return [ok[j] for j in order[:10]]


def lv(ms, lag=1, cost=0.001, fee=0.0015 / 12, chooser=None):
    out, prev = {}, None
    for t in ms:
        s = sh(t, -(lag - 1))
        mem = chooser(s) if chooser else members(s)
        r = IRA[t]
        mem = [i for i in mem if not np.isnan(r[i])]
        tw = {i: 1 / len(mem) for i in mem}
        to = 0.0 if prev is None else sum(abs(tw.get(i, 0) - prev.get(i, 0)) for i in set(tw) | set(prev))
        g = sum(v * r[i] for i, v in tw.items())
        out[t] = (1 + g - fee) * (1 - cost * to) - 1
        prev = {i: v * (1 + r[i]) / (1 + g) for i, v in tw.items()}
    return out


# ---------------------------------------------------------------- 湍流
kf = pd.read_csv(R / "sector-rotation-2026-11-26/inputs/processed/kf12_vw.csv", dtype={"month": str}).set_index("month")
X = kf[SECT].to_numpy() / 100
KM = list(kf.index)


def turb(win=120):
    d = {}
    for j in range(win, len(KM)):
        Hh = X[j - win:j]
        e = X[j] - Hh.mean(0)
        d[KM[j]] = float(e @ np.linalg.inv(np.cov(Hh.T, ddof=1)) @ e / X.shape[1])
    return d


def flags(d, q=0.8):
    ks = sorted(d)
    v = np.array([d[k] for k in ks])
    return {ks[i]: bool(v[i] >= np.quantile(v[:i + 1], q)) for i in range(119, len(ks))}


TD = turb()
FL = flags(TD)
FL90 = flags(TD, 0.9)

MS = mrange("1973-02", END)
H1, H2 = MS[:322], MS[322:]
MSL = mrange("1973-03", END)
BASE = {"MKT": MKT.to_dict(), "CASH": RF.to_dict()}


def B(ms, lag=1, cost=0.0005):
    return portfolio(ms, lambda t: {"MKT": w(t, lag), "CASH": 1 - w(t, lag)}, BASE, cost)


def C1(ms, lag=1, cost=0.0005, lvc=0.001, fee=0.0015 / 12, chooser=None):
    L = lv(ms, lag, lvc, fee, chooser)
    return portfolio(ms, lambda t: {"LV": w(t, lag), "CASH": 1 - w(t, lag)}, {**BASE, "LV": L}, cost)


def hh(f, t, lag=1):
    return 0.5 if f[sh(t, -lag)] else 1.0


def C2(ms, lag=1, cost=0.0005, f=None):
    f = FL if f is None else f
    return portfolio(ms, lambda t: {"MKT": w(t, lag) * hh(f, t, lag), "CASH": 1 - w(t, lag) * hh(f, t, lag)}, BASE, cost)


out = {}
bm = B(MS)
c1m, c2m = C1(MS), C2(MS)
out["main"] = {"B": stats(bm, MS), "C1": stats(c1m, MS), "C2": stats(c2m, MS)}
out["halves"] = {n: [{"c": stats(f(x), x), "b": stats(B(x), x)} for x in (H1, H2)] for n, f in (("C1", C1), ("C2", C2))}
out["lag"] = {"C1": {"c": stats(C1(MSL, 2), MSL), "b": stats(B(MSL, 2), MSL)},
              "C2": {"c": stats(C2(MSL, 2), MSL), "b": stats(B(MSL, 2), MSL)}}
out["cost2"] = {"C1": stats(C1(MS, cost=0.001, lvc=0.002, fee=0.003 / 12), MS), "C2": stats(C2(MS, cost=0.001), MS),
                "B": stats(B(MS, cost=0.001), MS)}
M15 = mrange("2015-01", END)
out["r6"] = {"B": stats(B(M15), M15), "C1": stats(C1(M15), M15), "C2": stats(C2(M15), M15)}

# D3
vc1 = out["main"]["C1"]["vol"]
lo, hi = 0.0, 1.0
for _ in range(80):
    mid = (lo + hi) / 2
    s = portfolio(MS, lambda t, k=mid: {"MKT": k * w(t), "CASH": 1 - k * w(t)}, BASE, 0.0005)
    if stats(s, MS)["vol"] < vc1:
        lo = mid
    else:
        hi = mid
k = (lo + hi) / 2
out["d3_c1"] = {"k": k, "Bk": stats(portfolio(MS, lambda t: {"MKT": k * w(t), "CASH": 1 - k * w(t)}, BASE, 0.0005), MS)}
c = sum(w(t) * hh(FL, t) for t in MS) / sum(w(t) for t in MS)
out["d3_c2"] = {"c": c, "Bs": stats(portfolio(MS, lambda t: {"MKT": c * w(t), "CASH": 1 - c * w(t)}, BASE, 0.0005), MS)}

# R3 C2
SIG = mrange("1973-01", sh(END, -1))
fl = [FL[m] for m in SIG]
N = len(SIG)
cnt = 0
for kk in range(1, N):
    f2 = {SIG[i]: fl[(i + kk) % N] for i in range(N)}
    s = C2(MS, f=f2)
    if mdd_list([s[t] for t in MS]) >= out["main"]["C2"]["mdd"]:
        cnt += 1
out["r3_c2_p"] = (1 + cnt) / N
# R3 C1（同一随机数流程）
rng = np.random.default_rng(20261206)
cnt = 0
for _ in range(1000):
    P = {}
    for t in MS:
        if t not in ELIG:
            ELIG[t] = elig(t)
        P[t] = [int(x) for x in rng.choice(ELIG[t][0], size=10, replace=False)]
    s = C1(MS, chooser=lambda tt, P=P: P[tt])
    if mdd_list([s[t] for t in MS]) >= out["main"]["C1"]["mdd"]:
        cnt += 1
out["r3_c1_p"] = (1 + cnt) / 1001


# R4
def r4(cs, bs):
    nav, pk, eps, cur = 1.0, 1.0, [], None
    for t in MS:
        nav *= 1 + bs[t]
        if nav < pk:
            cur = cur or {"m": [], "tr": 0.0}
            cur["m"].append(t)
            cur["tr"] = min(cur["tr"], nav / pk - 1)
        else:
            if cur:
                cur["m"].append(t)
                eps.append(cur)
                cur = None
            pk = nav
    if cur:
        eps.append(cur)
    eps = [e for e in eps if e["tr"] <= -0.10]
    best = max(eps, key=lambda e: np.prod([1 + cs[t] for t in e["m"]]) - np.prod([1 + bs[t] for t in e["m"]]))
    keep = [t for t in MS if t not in set(best["m"])]
    return {"removed": [best["m"][0], best["m"][-1]], "dMDD": mdd_list([cs[t] for t in keep]) - mdd_list([bs[t] for t in keep])}


out["r4"] = {"C1": r4(c1m, bm), "C2": r4(c2m, bm)}
out["X5"] = stats(C2(MS, f=FL90), MS)
Lm = lv(MS)
out["X8"] = stats(portfolio(MS, lambda t: {"LV": w(t) * hh(FL, t), "CASH": 1 - w(t) * hh(FL, t)}, {**BASE, "LV": Lm}, 0.0005), MS)
out["n_turb"] = sum(fl)

(HERE / "replication.json").write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")

# ---------------------------------------------------------------- 比对
res = json.loads((HERE / "results.json").read_text())
pairs = []


def add(name, a, b):
    pairs.append((name, float(a), float(b)))


for nm in ("B", "C1", "C2"):
    for kx in ("cagr", "mdd", "vol", "sharpe"):
        add(f"main.{nm}.{kx}", out["main"][nm][kx], res["main"][nm][kx])
for nm in ("C1", "C2"):
    for i in range(2):
        for side in ("c", "b"):
            for kx in ("cagr", "mdd"):
                add(f"halves.{nm}.{i}.{side}.{kx}", out["halves"][nm][i][side][kx], res["robust"]["halves"][nm][i][side][kx])
    for side in ("c", "b"):
        for kx in ("cagr", "mdd"):
            add(f"lag.{nm}.{side}.{kx}", out["lag"][nm][side][kx], res["robust"]["lag"][nm][side][kx])
    for kx in ("cagr", "mdd"):
        add(f"cost2.{nm}.{kx}", out["cost2"][nm][kx], res["robust"]["cost2"][nm]["c"][kx])
        add(f"r6.{nm}.{kx}", out["r6"][nm][kx], res["recent"]["2015"][nm][kx])
    add(f"r4.{nm}", out["r4"][nm]["dMDD"], res["robust"]["r4"][nm]["dMDD"])
add("cost2.B.cagr", out["cost2"]["B"]["cagr"], res["robust"]["cost2"]["C1"]["b"]["cagr"])
add("d3_c1.k", out["d3_c1"]["k"], res["verdict"]["C1"]["d3"]["k"])
add("d3_c1.Bk.cagr", out["d3_c1"]["Bk"]["cagr"], res["verdict"]["C1"]["d3"]["Bk"]["cagr"])
add("d3_c2.c", out["d3_c2"]["c"], res["verdict"]["C2"]["d3"]["c"])
add("d3_c2.Bs.cagr", out["d3_c2"]["Bs"]["cagr"], res["verdict"]["C2"]["d3"]["Bs"]["cagr"])
add("r3.C2.p", out["r3_c2_p"], res["robust"]["r3"]["C2"]["p"])
add("r3.C1.p", out["r3_c1_p"], res["robust"]["r3"]["C1"]["p"])
for kx in ("cagr", "mdd"):
    add(f"X5.{kx}", out["X5"][kx], res["explore"]["X5"]["X"][kx])
    add(f"X8.{kx}", out["X8"][kx], res["explore"]["X8"]["X"][kx])
add("n_turb", out["n_turb"], res["report"]["turbulence"]["n"])
diffs = [(n, abs(a - b)) for n, a, b in pairs]
worst = max(diffs, key=lambda x: x[1])
summary = {"n": len(pairs), "maxDiff": worst[1], "worst": worst[0],
           "r4_removed_same": out["r4"]["C1"]["removed"] == res["robust"]["r4"]["C1"]["removed"]
           and out["r4"]["C2"]["removed"] == res["robust"]["r4"]["C2"]["removed"]}
out["compare"] = summary
(HERE / "replication.json").write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
print(json.dumps(summary, ensure_ascii=False))
if worst[1] > 1e-9 or not summary["r4_removed_same"]:
    raise SystemExit("第二实现不一致")
