#!/usr/bin/env python3
"""L-081 第二实现：pandas 向量化，只依据 SPEC.md，不 import modules.py / common.py / run.py。

直接读 ff-factors.json（大盘、现金）、robustness-2026-11-25/inputs.json（v2.2 pageFinal 档位）、legs_us.csv（KF 大盘腿）。
独立算 B、H、C1、C2 的主窗口与两半年化 / 回撤 / 夏普，R2、R4、R5 的关键数字、2009 年累计与 R3 自助法 p，
与 results.json 比对 → replication.json。
"""
import json
import math
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
R = HERE.parent
SHARE = {"offense": 1.0, "lean-offense": 0.85, "neutral": 0.70, "lean-defense": 0.50, "defense": 0.30}

ff = json.loads((R / "trend-1871-2026-11-26/inputs/ff-factors.json").read_text())
fdf = pd.DataFrame(ff["rows"], columns=["m", "x", "rf"]).set_index("m")
MKT = (fdf.x + fdf.rf) / 100
RF = fdf.rf / 100
tiers = pd.Series({r["d"]: r["pageFinal"] for r in json.loads((R / "robustness-2026-11-25/inputs.json").read_text())["realtime"]})
share = tiers.map(SHARE)
legs = pd.read_csv(R / "style-rotation-2026-11-28/inputs/legs_us.csv", index_col="month")
assert legs.index.max() <= "2023-10"


def per(a, b):
    p = pd.period_range(a, b, freq="M")
    return [str(x) for x in p]


def shifted_share(ms, lag):
    idx = pd.PeriodIndex(ms, freq="M") - lag
    return share.reindex([str(x) for x in idx]).to_numpy()


def sim(ms, mix, lag=1, cost=0.0005, mult=1.0):
    """mix: {列: 股票部分内的比例}；列名 'MKT' 或 legs 的列。返回月净收益 Series。"""
    drag = {"M+": 0.010, "P+": 0.0035}
    cols = list(mix) + ["CASH"]
    rets = pd.DataFrame(index=ms)
    for c in mix:
        rets[c] = MKT.reindex(ms).to_numpy() if c == "MKT" else legs[c].reindex(ms).to_numpy() - mult * drag[c] / 12
    rets["CASH"] = RF.reindex(ms).to_numpy()
    w = shifted_share(ms, lag)
    W = np.column_stack([w * mix[c] for c in mix] + [1 - w])
    Rm = rets[cols].to_numpy()
    gross = (W * Rm).sum(axis=1)
    grown = W[:-1] * (1 + Rm[:-1])
    drift = grown / grown.sum(axis=1, keepdims=True)
    to = np.concatenate([[0.0], np.abs(W[1:] - drift).sum(axis=1)])
    return pd.Series(gross - cost * to, index=ms)


def stats(s):
    ms = list(s.index)
    wealth = (1 + s).cumprod()
    dd = (wealth / np.maximum(wealth.cummax(), 1.0) - 1).min()
    ex = s - RF.reindex(ms).to_numpy()
    return {"cagr": float(wealth.iloc[-1] ** (12 / len(s)) - 1), "mdd": float(min(dd, 0.0)),
            "sharpe": float(ex.mean() / ex.std(ddof=1) * math.sqrt(12))}


MIX = {"B": {"MKT": 1.0}, "C1": {"M+": 1.0}, "C2": {"M+": 0.5, "P+": 0.5}}
MAIN, H1, H2 = per("1973-02", "2023-10"), per("1973-02", "1998-06"), per("1973-02", "1998-06")
H2 = per("1998-07", "2023-10")
out = {}
for nm, ms in (("main", MAIN), ("H1", H1), ("H2", H2)):
    for k, mx in MIX.items():
        out[f"{nm}.{k}"] = stats(sim(ms, mx))
    out[f"{nm}.H"] = stats(MKT.reindex(ms))
LAGW = MAIN[1:]
for k, mx in MIX.items():
    out[f"lag2.{k}"] = stats(sim(LAGW, mx, lag=2))
    out[f"cost2.{k}"] = stats(sim(MAIN, mx, cost=0.001, mult=2.0))

ser = {k: sim(MAIN, mx) for k, mx in MIX.items()}
ser["H"] = MKT.reindex(MAIN)
for k in ["C1", "C2"]:
    lc = np.log1p(ser[k]).groupby(lambda m: m[:4]).sum() - np.log1p(ser["B"]).groupby(lambda m: m[:4]).sum()
    yb = lc.idxmax()
    keep = [m for m in MAIN if m[:4] != yb]
    out[f"R4.{k}"] = {"year": yb, "dCagr": stats(ser[k][keep])["cagr"] - stats(ser["B"][keep])["cagr"]}
for k in ["C1", "C2", "B", "H"]:
    out[f"y2009.{k}"] = float((1 + ser[k][per("2009-01", "2009-12")]).prod() - 1)
    out[f"mm2009.{k}"] = float((1 + ser[k][per("2009-03", "2009-05")]).prod() - 1)


def boot(d, seed=20261130, reps=10000, block=12):
    """同一算法的逐元素循环重写：每次先抽 n 个均匀数 u、再抽 n 个起点 s；u<1/12 或首位开新块。"""
    n = len(d)
    rng = np.random.default_rng(seed)
    obs = float(np.mean(d))
    cnt = 0
    for _ in range(reps):
        u = rng.random(n)
        s = rng.integers(0, n, n)
        tot, cur = 0.0, 0
        for i in range(n):
            cur = s[i] if (i == 0 or u[i] < 1 / block) else (cur + 1) % n
            tot += d[cur]
        if tot / n - obs >= obs:
            cnt += 1
    return (1 + cnt) / (reps + 1)


for k in ["C1", "C2"]:
    out[f"R3p.{k}"] = boot((ser[k] - ser["B"]).to_numpy())

# 与主实现比对
res = json.loads((HERE / "results.json").read_text())
pairs = []
for nm in ("C1", "C2", "B", "H"):
    for f in ("cagr", "mdd", "sharpe"):
        pairs.append((f"main.{nm}.{f}", out[f"main.{nm}"][f], res["main"][nm][f]))
for k in ("C1", "C2"):
    rows = {r["id"]: r for r in res["gates"][k]["rows"]}
    for h in rows["R1"]["halves"]:
        pairs.append((f"{h['half']}.{k}.cagr", out[f"{h['half']}.{k}"]["cagr"], h["cagr"]))
        pairs.append((f"{h['half']}.B.cagr", out[f"{h['half']}.B"]["cagr"], h["cagrB"]))
        pairs.append((f"{h['half']}.{k}.mdd", out[f"{h['half']}.{k}"]["mdd"], h["mdd"]))
        pairs.append((f"{h['half']}.B.mdd", out[f"{h['half']}.B"]["mdd"], h["mddB"]))
        pairs.append((f"{h['half']}.{k}.sharpe", out[f"{h['half']}.{k}"]["sharpe"], h["sharpe"]))
    for g, key in (("R2", "lag2"), ("R5", "cost2")):
        pairs.append((f"{g}.{k}.cagr", out[f"{key}.{k}"]["cagr"], rows[g]["cagr"]))
        pairs.append((f"{g}.B.cagr", out[f"{key}.B"]["cagr"], rows[g]["cagrB"]))
        pairs.append((f"{g}.{k}.mdd", out[f"{key}.{k}"]["mdd"], rows[g]["mdd"]))
        pairs.append((f"{g}.B.mdd", out[f"{key}.B"]["mdd"], rows[g]["mddB"]))
    pairs.append((f"R4.{k}.dCagr", out[f"R4.{k}"]["dCagr"], rows["R4"]["dCagr"]))
    if out[f"R4.{k}"]["year"] != rows["R4"]["year"]:
        raise SystemExit("R4 年份不一致")
for k in ("C1", "C2", "B", "H"):
    pairs.append((f"y2009.{k}", out[f"y2009.{k}"], res["crash"]["y2009"][k]))
    pairs.append((f"mm2009.{k}", out[f"mm2009.{k}"], res["crash"]["mar_may2009"][k]))
diffs = [abs(a - b) for _, a, b in pairs]
pdiff = max(abs(out[f"R3p.{k}"] - next(r for r in res["gates"][k]["rows"] if r["id"] == "R3")["p"]) for k in ("C1", "C2"))
rep = {"n": len(pairs), "maxDiff": max(diffs), "tolerance": 1e-8, "R3_pMaxDiff": pdiff, "R3_tolerance": 0.005,
       "ok": max(diffs) <= 1e-8 and pdiff <= 0.005,
       "R3p": {k: out[f"R3p.{k}"] for k in ("C1", "C2")},
       "worst": sorted(((abs(a - b), n) for n, a, b in pairs), reverse=True)[:3]}
(HERE / "replication.json").write_text(json.dumps(rep, indent=1, ensure_ascii=False) + "\n")
print(json.dumps(rep, ensure_ascii=False))
if not rep["ok"]:
    raise SystemExit("第二实现不一致")
