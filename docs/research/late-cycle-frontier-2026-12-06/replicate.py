#!/usr/bin/env python3
"""L-130 第二实现（不 import common / run / modules）：pandas 独立重建 R 区、GSY 排除集与组合，
重算 B、H、C1、C2 的关键数字，与 results.json 比对 → replication.json。"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
RD = HERE.parent
P = pd.Period


def mlist(a, b):
    return pd.period_range(a, b, freq="M")


# ---------------------------------------------------------------- 数据
ff = json.loads((RD / "trend-1871-2026-11-26/inputs/ff-factors.json").read_text())["rows"]
ffd = pd.DataFrame(ff, columns=["m", "mrf", "rf"])
ffd.index = pd.PeriodIndex(ffd.m, freq="M")
RF = ffd.rf / 100
MKT = (ffd.mrf + ffd.rf) / 100
rt = json.loads((RD / "robustness-2026-11-25/inputs.json").read_text())["realtime"]
LAD = ["defense", "lean-defense", "neutral", "lean-offense", "offense"]
SH = np.array([0.30, 0.50, 0.70, 0.85, 1.00])
tier = pd.Series({P(r["d"], "M"): LAD.index(r["pageFinal"]) for r in rt})

ind = json.loads((RD / "defensive-tilt-2026-11-26/inputs/industry.json").read_text())
names = ind["industries"]
ret = pd.DataFrame([r for _, r in ind["returns"]], index=pd.PeriodIndex([d for d, _ in ind["returns"]], freq="M"),
                   columns=names, dtype=float) / 100
firms = pd.DataFrame([r for _, r in ind["firms"]], index=pd.PeriodIndex([d for d, _ in ind["firms"]], freq="M"), columns=names, dtype=float)
size = pd.DataFrame([r for _, r in ind["size"]], index=pd.PeriodIndex([d for d, _ in ind["size"]], freq="M"), columns=names, dtype=float)
gw = pd.read_csv(RD / "predictor-zoo-us-2026-11-30/inputs/gw-monthly-2025.csv")
gw.index = pd.PeriodIndex(gw.month, freq="M")
spx = gw["Index"].dropna().copy()
extra = pd.Series({P(m, "M"): v for m, v in ind["spxClose"] if m > "2025-12"})
spx = pd.concat([spx, extra]).sort_index()


def fred(n):
    d = pd.read_csv(HERE / "inputs" / f"{n}.csv")
    d = d[d[n].astype(str) != "."]
    return pd.Series(d[n].astype(float).values, index=pd.PeriodIndex(d.observation_date.str[:7], freq="M"))


# ---------------------------------------------------------------- R 区
def rz_series(sig):
    gdp = fred("GDP")
    cb = (fred("TBSDODNS") / 1000 / gdp).dropna()
    ch = (fred("CMDEBT") / 1000 / gdp).dropna()
    hp = np.log(fred("QUSR628BIS"))
    d3 = lambda s: (s - s.shift(12)).dropna()   # 季度序列，shift 12 行 = 12 个季度（序列连续）
    cb3, ch3, hp3 = d3(cb), d3(ch), d3(hp)
    cpi = fred("CPIAUCNS")
    real = np.log(spx) - np.log(cpi.shift(1, freq="M").reindex(spx.index))
    eq3 = (real - real.shift(36, freq="M").reindex(real.index)).dropna()

    def asof(s, m):
        avail = s.index + 5                         # 季度首月 + 5 = 季末 + 3
        ok = s[avail <= m]
        return ok.iloc[-1] if len(ok) else np.nan
    out = {}
    for m in sig:
        b, h, p, e = asof(cb3, m), asof(ch3, m), asof(hp3, m), eq3.get(m, np.nan)
        out[m] = bool((b > 0.0899 and e > 0.2656) or (h > 0.0760 and p > 0.1267))
    return pd.Series(out)


# ---------------------------------------------------------------- GSY
def gsy_excl():
    g = np.log1p(ret)
    mk = np.log1p(MKT)
    c2 = np.expm1(g.rolling(24).sum())
    c5 = np.expm1(g.rolling(60, min_periods=60).sum())
    c1 = np.expm1(g.shift(12).rolling(12).sum())
    m2 = np.expm1(mk.rolling(24).sum()).reindex(ret.index)
    full60 = ret.notna().astype(int).rolling(60).sum() == 60
    flag = (c2 >= 1.0) & (c2.sub(m2, axis=0) >= 1.0) & (c5 >= 0.5) & ((c2 - c1) >= 1.228) & full60
    flag = flag & m2.notna().values[:, None]
    excl = pd.DataFrame(False, index=ret.index.append(pd.PeriodIndex([ret.index[-1] + 1])), columns=names)
    for col in names:
        until = None
        for m in ret.index:
            if flag.at[m, col] and (until is None or until < m + 1):
                until = m + 24
            if until is not None and until >= m + 1:
                excl.at[m + 1, col] = True
    return excl


# ---------------------------------------------------------------- 组合
def simulate(ms, weights, cost):
    """weights：{月: {资产: 权重}}；资产收益取 MKT / CASH / 行业名。"""
    out, prev = [], None
    for t in ms:
        w = weights[t]
        r = {k: (MKT[t] if k == "MKT" else RF[t] if k == "CASH" else (0.0 if np.isnan(ret.at[t, k]) else ret.at[t, k])) for k in w}
        gross = sum(w[k] * r[k] for k in w)
        tc = 0.0 if prev is None else sum(abs(w.get(k, 0) - prev.get(k, 0)) for k in set(w) | set(prev))
        out.append(gross - cost * tc)
        prev = {k: w[k] * (1 + r[k]) / (1 + gross) for k in w}
    return pd.Series(out, index=ms)


def summ(s):
    nav = (1 + s).cumprod()
    dd = (nav / np.maximum(nav.cummax(), 1.0) - 1).min()
    ex = s - RF.reindex(s.index)
    return {"cagr": nav.iloc[-1] ** (12 / len(s)) - 1, "mdd": min(dd, 0.0), "sharpe": ex.mean() / ex.std(ddof=1) * np.sqrt(12)}


MAIN = mlist("1973-02", "2026-09")
RZ = rz_series(mlist("1972-01", "2026-09"))
EX = gsy_excl()


def w_of(kind, t, lag=1):
    k = tier[t - 1]
    if kind == "C1" and RZ[t - lag]:
        k = max(k - 1, 0)
    e = SH[k]
    if kind == "H":
        return {"MKT": 1.0}, 1.0
    w = {"MKT": e, "CASH": 1 - e}
    if kind == "C2":
        src = t - (lag - 1)
        xs = [c for c in names if EX.at[src, c]] if src in EX.index else []
        if xs:
            caps = (firms.loc[t - 1] * size.loc[t - 1]).where((firms.loc[t - 1] > 0) & (size.loc[t - 1] > 0) & ret.loc[t].notna(), 0.0)
            om = caps / caps.sum()
            s = 0.0
            for c in xs:
                if om[c] > 0:
                    w[c] = -e * om[c]
                    s += om[c]
            w["CASH"] = 1 - e + e * s
            return w, e * (1 - s)
    return w, e


def series(kind, ms, cost=0.0005, lag=1):
    W, S = {}, []
    for t in ms:
        W[t], e = w_of(kind, t, lag)
        S.append(e)
    return simulate(ms, W, 0.0 if kind == "H" else cost), float(np.mean(S))


def main():
    res = json.loads((HERE / "results.json").read_text())
    s15 = mlist("2015-01", "2026-09")
    mine = {}
    for k in ("B", "H", "C1", "C2"):
        s, sh = series(k, MAIN)
        mine[k] = {**summ(s), "avgShare": sh}
        a, _ = series(k, s15)
        mine[k + "_2015"] = summ(a)
    for k in ("C1", "C2"):
        mine[k + "_lag2"] = summ(series(k, MAIN, lag=2)[0])
        mine[k + "_cost2"] = summ(series(k, MAIN, cost=0.001)[0])
    mine["B_cost2"] = summ(series("B", MAIN, cost=0.001)[0])
    ref = {
        "B": {**{x: res["B"][x] for x in ("cagr", "mdd", "sharpe")}, "avgShare": res["B"]["avgShare"]},
        "H": {x: res["H"][x] for x in ("cagr", "mdd", "sharpe")},
        "C1": {**{x: res["C1"]["main"]["C"][x] for x in ("cagr", "mdd", "sharpe")}, "avgShare": res["C1"]["main"]["C"]["avgShare"]},
        "C2": {**{x: res["C2"]["main"]["C"][x] for x in ("cagr", "mdd", "sharpe")}, "avgShare": res["C2"]["main"]["C"]["avgShare"]},
        "B_2015": {x: res["segmentsHB"]["s2015"]["B"][x] for x in ("cagr", "mdd", "sharpe")},
        "H_2015": {x: res["segmentsHB"]["s2015"]["H"][x] for x in ("cagr", "mdd", "sharpe")},
        "C1_2015": {x: res["C1"]["segments"]["s2015"]["C"][x] for x in ("cagr", "mdd", "sharpe")},
        "C2_2015": {x: res["C2"]["segments"]["s2015"]["C"][x] for x in ("cagr", "mdd", "sharpe")},
        "C1_lag2": {x: res["C1"]["lag2"][x] for x in ("cagr", "mdd", "sharpe")},
        "C2_lag2": {x: res["C2"]["lag2"][x] for x in ("cagr", "mdd", "sharpe")},
    }
    diffs = {}
    for k, v in ref.items():
        for x, val in v.items():
            diffs[f"{k}.{x}"] = abs(mine[k][x] - val)
    # 成本翻倍：比较差值
    for k in ("C1", "C2"):
        d = [mine[k + "_cost2"]["mdd"] - mine["B_cost2"]["mdd"], mine[k + "_cost2"]["cagr"] - mine["B_cost2"]["cagr"]]
        for j, val in enumerate(res[k]["gates"]["R5"]["value"]):
            diffs[f"{k}.R5[{j}]"] = abs(d[j] - val)
    # 信号核对
    rzm = [str(m) for m in RZ.index if RZ[m] and "1973-01" <= str(m) <= "2026-08"]
    diffs["rzMonthsMatch"] = 0.0 if rzm == res["rzMonths"] else 1.0
    mx = max(diffs.values())
    out = {"n": len(diffs), "maxDiff": float(mx), "ok": bool(mx <= 1e-9), "diffs": diffs, "mine": mine}
    (HERE / "replication.json").write_text(json.dumps(out, ensure_ascii=False, indent=1, default=float))
    print(json.dumps({"n": len(diffs), "maxDiff": float(mx), "ok": bool(mx <= 1e-9),
                      "worst": sorted(diffs.items(), key=lambda kv: -kv[1])[:5]}, ensure_ascii=False))


if __name__ == "__main__":
    main()
