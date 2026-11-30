#!/usr/bin/env python3
"""L-089 第二实现（不 import ctcommon / run / modules）：pandas 从原始文件独立重建拼接收益、13612W / SMA12、
DAA 金丝雀、v2.2 档位与组合，重算关键数字并与 results.json 比对 → replication.json。"""
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
SHARE = {"offense": 1.0, "lean-offense": 0.85, "neutral": 0.70, "lean-defense": 0.50, "defense": 0.30}

# ---------------------------------------------------------------- 原始数据
ff = json.loads((ROOT / "docs/research/trend-1871-2026-11-26/inputs/ff-factors.json").read_text())["rows"]
idx = pd.PeriodIndex([r[0] for r in ff], freq="M")
MKT = pd.Series([(r[1] + r[2]) / 100 for r in ff], index=idx)
RF = pd.Series([r[2] / 100 for r in ff], index=idx)
tiers = json.loads((ROOT / "docs/research/robustness-2026-11-25/inputs.json").read_text())["realtime"]
W = pd.Series({pd.Period(r["d"], "M"): SHARE[r["pageFinal"]] for r in tiers})

yf = json.loads((HERE / "inputs/yahoo_monthly.json").read_text())["series"]
px = {k: pd.Series({pd.Period(m, "M"): p for m, p, _ in v["rows"]}) for k, v in yf.items()}
g = pd.read_csv(ROOT / "research-py/data/processed/gold_daily.csv", parse_dates=["date"])
gm = g.groupby(g["date"].dt.to_period("M"))["price"].last()
def mret(s, fee=0.0):
    """相邻两个月末都有价格的月份才给收益。"""
    s = s.sort_index()
    ords = np.array([p.ordinal for p in s.index])
    r = s / s.shift(1) - 1 - fee
    ok = np.r_[False, np.diff(ords) == 1]
    return r[ok]


gr = mret(gm, 0.004 / 12)


SRC = {k: mret(v) for k, v in px.items()}
SRC["GOLDSPOT"] = gr
CH = {"SPY": ["SPY", "VFINX"], "QQQ": ["QQQ", "^NDX"], "IWM": ["IWM", "NAESX"], "VGK": ["VGK", "VEURX"],
      "EWJ": ["EWJ"], "VWO": ["VWO", "VEIEX"], "VEA": ["VEA", "EFA", "VTMGX"], "EFA": ["EFA", "VTMGX"],
      "EEM": ["EEM", "VEIEX"], "VNQ": ["VNQ", "VGSIX"], "DBC": ["DBC", "PCRIX"], "GSG": ["GSG", "PCRIX"],
      "GLD": ["GLD", "GOLDSPOT"], "TLT": ["TLT", "VUSTX"], "IEF": ["IEF", "VFITX"], "SHY": ["SHY", "VFISX"],
      "LQD": ["LQD", "VWESX"], "HYG": ["HYG", "VWEHX"], "BND": ["BND", "VBMFX"], "TIP": ["TIP", "VIPSX"]}
END = pd.Period("2026-09", "M")
RET = {}
for a, chain in CH.items():
    s = SRC[chain[-1]]
    for c in reversed(chain[:-1]):
        s = SRC[c].combine_first(s)
    s = s[s.index <= END]
    full = pd.period_range(s.index.min(), s.index.max(), freq="M")
    assert len(full) == len(s), a
    RET[a] = s
RET["BIL"] = RF[RF.index <= END]
RET["MKT"] = MKT
RET["CASH"] = RF
TR = {}
for a, r in RET.items():
    t = (1 + r).cumprod()
    t.loc[r.index.min() - 1] = 1.0
    TR[a] = t.sort_index()


def rk(a, m, k):
    return TR[a][m] / TR[a][m - k] - 1


def w13612(a, m):
    return 12 * rk(a, m, 1) + 4 * rk(a, m, 3) + 2 * rk(a, m, 6) + rk(a, m, 12)


def sma12(a, m):
    return TR[a][m] / TR[a][[m - k for k in range(13)]].mean() - 1


def best(names, f, m, k=1):
    v = sorted([(f(n, m), -i, n) for i, n in enumerate(names)], reverse=True)
    return [n for _, _, n in v[:k]]


# ---------------------------------------------------------------- 引擎
def simulate(months, weights, cost=0.0005):
    out, prev = [], None
    for t in months:
        w = {k: v for k, v in weights(t).items() if abs(v) > 0}
        assert abs(sum(w.values()) - 1) < 1e-9
        r = {k: RET[k][t] for k in w}
        gross = sum(w[k] * r[k] for k in w)
        to = 0.0 if prev is None else sum(abs(w.get(k, 0) - prev.get(k, 0)) for k in set(w) | set(prev))
        out.append(gross - cost * to)
        prev = {k: w[k] * (1 + r[k]) / (1 + gross) for k in w}
    return pd.Series(out, index=months)


def stats(r):
    wealth = (1 + r).cumprod()
    cagr = wealth.iloc[-1] ** (12 / len(r)) - 1
    mdd = (wealth / np.maximum.accumulate(np.r_[1.0, wealth.values])[1:] - 1).min()
    ex = r - RF[r.index]
    return {"cagr": float(cagr), "mdd": float(min(mdd, 0.0)), "sharpe": float(ex.mean() / ex.std(ddof=1) * np.sqrt(12))}


def P(a, b):
    return pd.period_range(a, b, freq="M")


FIRST = pd.Period("1995-05", "M")
SIGS = P("1995-05", "2026-08")
B_BAD = {m: int(w13612("VWO", m) < 0) + int(w13612("BND", m) < 0) for m in P("1995-05", "2026-09")}
ZZ = {m: best(["SHY", "IEF", "LQD"], w13612, m)[0] for m in P("1995-05", "2026-09")}


def sig(t, lag):
    s = t - lag
    return max(s, FIRST) if lag == 2 else s


def wB(lag=1):
    return lambda t: {"MKT": W[sig(t, lag)], "CASH": 1 - W[sig(t, lag)]}


def wC1(lag=1, bad=None, cut="Z"):
    bad = bad or B_BAD

    def f(t):
        s = sig(t, lag)
        w, b = W[s], bad[s]
        z = ZZ[s] if cut == "Z" else "CASH"
        d = {"MKT": w * (1 - b / 2), "CASH": 1 - w}
        d[z] = d.get(z, 0) + w * b / 2
        return d
    return f


def wC2(lag=1, bad=None):
    bad = bad or B_BAD

    def f(t):
        s = sig(t, lag)
        return {"MKT": 1.0} if bad[s] == 0 else {"MKT": W[s], "CASH": 1 - W[s]}
    return f


WIN = P("1995-06", "2026-09")
SEGS = {"main": WIN, "H1": P("1995-06", "2011-01"), "H2": P("2011-02", "2026-09"), "pre": P("1995-06", "2018-07"),
        "post": P("2018-08", "2026-09"), "s2015": P("2015-01", "2026-09")}
mine = {}
for seg, ms in SEGS.items():
    for k, f in [("B", wB()), ("C1", wC1()), ("C2", wC2())]:
        mine[f"{seg}.{k}"] = stats(simulate(ms, f))
    mine[f"{seg}.H"] = stats(MKT[ms])
for k, f in [("B", wB(2)), ("C1", wC1(2)), ("C2", wC2(2))]:
    mine[f"lag.{k}"] = stats(simulate(WIN, f))
for k, f in [("B", wB()), ("C1", wC1()), ("C2", wC2())]:
    mine[f"cost2x.{k}"] = stats(simulate(WIN, f, 0.001))
kappa = float(np.mean([1 - B_BAD[t - 1] / 2 for t in WIN]))


def wS(t):
    s = t - 1
    w = W[s]
    d = {"MKT": w * kappa, "CASH": 1 - w}
    d[ZZ[s]] = d.get(ZZ[s], 0) + w * (1 - kappa)
    return d


mine["D3.static"] = stats(simulate(WIN, wS))
mine["X1"] = stats(simulate(WIN, wC1(cut="CASH")))


def wX2(t):
    s = t - 1
    b = B_BAD[s]
    d = {"MKT": 1 - b / 2}
    d[ZZ[s]] = d.get(ZZ[s], 0) + b / 2
    return d


mine["X2"] = stats(simulate(WIN, wX2))

# 安慰剂（循环平移 b）
n = len(SIGS)
arr = [B_BAD[s] for s in SIGS]
pl1, pl2 = [], []
for tau in range(12, 365):
    sh = dict(B_BAD)
    for i, s in enumerate(SIGS):
        sh[s] = arr[(i + tau) % n]
    pl1.append(stats(simulate(WIN, wC1(bad=sh)))["mdd"])
    pl2.append(stats(simulate(WIN, wC2(bad=sh)))["cagr"])
mine["R3.p.C1"] = (1 + sum(v >= mine["main.C1"]["mdd"] for v in pl1)) / 354
mine["R3.p.C2"] = (1 + sum(v >= mine["main.C2"]["cagr"] for v in pl2)) / 354

# 原文策略 S2 DAA-G12、S3 BAA-G12（2003-08 至 2026-09，成本 0.10%）
SW = P("2003-08", "2026-09")


def wDAA(t):
    m = t - 1
    b = int(w13612("VWO", m) < 0) + int(w13612("BND", m) < 0)
    cf = min(b / 2, 1)
    k = int(round((1 - cf) * 6))
    d = {}
    for a in best(["SPY", "IWM", "QQQ", "VGK", "EWJ", "VWO", "VNQ", "GSG", "GLD", "TLT", "HYG", "LQD"], w13612, m, k):
        d[a] = d.get(a, 0) + 1 / 6
    c = best(["SHY", "IEF", "LQD"], w13612, m)[0]
    d[c] = d.get(c, 0) + cf
    return d


def wBAA(t):
    m = t - 1
    d = {}
    if any(w13612(a, m) < 0 for a in ["SPY", "VWO", "VEA", "BND"]):
        for a in best(["TIP", "DBC", "BIL", "IEF", "TLT", "LQD", "BND"], sma12, m, 3):
            a2 = "BIL" if sma12(a, m) < sma12("BIL", m) else a
            d[a2] = d.get(a2, 0) + 1 / 3
    else:
        for a in best(["SPY", "QQQ", "IWM", "VGK", "EWJ", "VWO", "VNQ", "DBC", "GLD", "TLT", "HYG", "LQD"], sma12, m, 6):
            d[a] = d.get(a, 0) + 1 / 6
    return d


mine["S2"] = stats(simulate(SW, wDAA, 0.001))
mine["S3"] = stats(simulate(SW, wBAA, 0.001))

# ---------------------------------------------------------------- 比对
R = json.loads((HERE / "results.json").read_text())
ref = {}
pmap = {"main": None, "H1": "H1", "H2": "H2", "pre": "pre", "post": "post", "s2015": "2015"}
for seg, key in pmap.items():
    for k in ("B", "C1", "C2", "H"):
        src = R["main"][k] if key is None else R["periods"][key][k]
        ref[f"{seg}.{k}"] = {x: src[x] for x in ("cagr", "mdd", "sharpe")}
for k in ("B", "C1", "C2"):
    ref[f"lag.{k}"] = {x: R["lag"][k][x] for x in ("cagr", "mdd", "sharpe")}
    ref[f"cost2x.{k}"] = {x: R["cost2x"][k][x] for x in ("cagr", "mdd", "sharpe")}
d3 = next(g for g in R["gates"]["C1"] if g["id"] == "D3")["static"]
ref["D3.static"] = {x: d3[x] for x in ("cagr", "mdd", "sharpe")}
for xid in ("X1", "X2"):
    e = next(r for r in R["explore"] if r["id"] == xid)
    ref[xid] = {x: e[x] for x in ("cagr", "mdd", "sharpe")}
for sid in ("S2", "S3"):
    e = next(r for r in R["standalone"] if r["id"] == sid)["full"]
    ref[sid] = {x: e[x] for x in ("cagr", "mdd", "sharpe")}
ref["R3.p.C1"] = next(g for g in R["gates"]["C1"] if g["id"] == "R3")["p"]
ref["R3.p.C2"] = next(g for g in R["gates"]["C2"] if g["id"] == "R3")["p"]

diffs = {}
for k, v in ref.items():
    if isinstance(v, dict):
        diffs[k] = max(abs(v[x] - mine[k][x]) for x in v)
    else:
        diffs[k] = abs(v - mine[k])
worst = max(diffs.values())
out = {"compared": len(diffs), "maxDiff": worst, "tolerance": 1e-9, "ok": worst <= 1e-9, "diffs": diffs}
(HERE / "replication.json").write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
print(json.dumps({"compared": len(diffs), "maxDiff": worst, "ok": worst <= 1e-9}))
bad = {k: v for k, v in diffs.items() if v > 1e-9}
if bad:
    print(bad)
    raise SystemExit(1)
