#!/usr/bin/env python3
"""L-080 第二实现（SPEC 第 7 节）：pandas 向量化，只依据 SPEC.md，不 import modules.py / signals.py / run.py。

从原始输入独立重算：Ken French 大盘与现金、v2.2 档位、标普日收盘 → 月度已实现方差、月末 VIX → VRP、高位 HI 与负值 NEG，
再算 B、H、C1、C2 主窗口与两半的年化、回撤、夏普，以及 R2（信号晚一个月）、R5（成本翻倍）的年化与回撤；与 results.json 比较（容差 1e-8）。
用法：research-py/.venv/bin/python -I docs/research/option-sentiment-us-2026-11-30/replicate.py
输出：同目录 replication.json。
"""
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
RS = ROOT / "docs/research"

ff = json.loads((RS / "trend-1871-2026-11-26/inputs/ff-factors.json").read_text())
ffd = pd.DataFrame(ff["rows"], columns=["m", "mktrf", "rf"]).set_index("m")
mkt = (ffd["mktrf"] + ffd["rf"]) / 100
rf = ffd["rf"] / 100
share_map = {"offense": 1.0, "lean-offense": 0.85, "neutral": 0.70, "lean-defense": 0.50, "defense": 0.30}
rt = json.loads((RS / "robustness-2026-11-25/inputs.json").read_text())["realtime"]
share = pd.Series({r["d"]: share_map[r["pageFinal"]] for r in rt})

G = json.loads((RS / "gsr-vix-bottom-2026-11-29/inputs.json").read_text())
spx = pd.Series({d: c for d, c in G["daily"]["spx"]}).sort_index()
vix = pd.Series({d: c for d, c in G["daily"]["vix"]}).sort_index()
lr = np.log(spx).diff().dropna()
mon = lr.index.str[:7]
rv = (lr ** 2).groupby(mon).agg(lambda x: 252 / len(x) * x.sum() * 1e4)
vix_m = vix.groupby(vix.index.str[:7]).last()
vrp = (vix_m ** 2 - rv.reindex(vix_m.index)).dropna()
hi = vrp >= vrp.expanding(min_periods=24).quantile(0.8)
hi &= vrp.expanding().count() >= 24
neg = vrp < 0

idx = pd.period_range("1990-02", "2026-09", freq="M").strftime("%Y-%m")


def shift_month(lbls, k):
    return (pd.PeriodIndex(lbls, freq="M") + k).strftime("%Y-%m")


def lagged(series, k, lbls):
    return pd.Series(series.reindex(shift_month(lbls, -k)).values, index=lbls)


def equity(name, lbls, sig_lag=0):
    w = lagged(share, 1, lbls)
    hik = [lagged(hi, k + sig_lag, lbls).eq(True) for k in (1, 2, 3)]
    refill = hik[0] | hik[1] | hik[2]
    e = w.where(~refill, 1.0)
    if name == "C2":
        n1 = lagged(neg, 1 + sig_lag, lbls).eq(True)
        e = e.where(~n1, np.minimum(w, 0.5))
    if name == "B":
        e = w
    if name == "H":
        e = pd.Series(1.0, index=lbls)
    return e.astype(float)


def portfolio(e, lbls, cost):
    m, c = mkt.reindex(lbls).values, rf.reindex(lbls).values
    ev = e.values
    gross = ev * m + (1 - ev) * c
    drift = ev * (1 + m) / (1 + gross)
    to = np.zeros(len(ev))
    to[1:] = 2 * np.abs(ev[1:] - drift[:-1])
    return pd.Series(gross - cost * to, index=lbls)


def metrics(r, lbls):
    wealth = (1 + r).cumprod()
    cg = wealth.iloc[-1] ** (12 / len(r)) - 1
    dd = (wealth / np.maximum(wealth.cummax(), 1.0) - 1).min()
    ex = r - rf.reindex(lbls)
    return {"cagr": float(cg), "mdd": float(min(dd, 0.0)), "sharpe": float(ex.mean() / ex.std(ddof=1) * np.sqrt(12))}


out = {}
wins = {"main": idx, "H1": pd.period_range("1990-02", "2008-05", freq="M").strftime("%Y-%m"),
        "H2": pd.period_range("2008-06", "2026-09", freq="M").strftime("%Y-%m")}
for name in ["B", "H", "C1", "C2"]:
    for wn, lb in wins.items():
        r = mkt.reindex(lb) if name == "H" else portfolio(equity(name, lb), lb, 0.0005)
        out[f"{name}.{wn}"] = metrics(r, lb)
for name in ["C1", "C2"]:
    out[f"{name}.R2"] = metrics(portfolio(equity(name, idx, sig_lag=1), idx, 0.0005), idx)
    out[f"{name}.R5"] = metrics(portfolio(equity(name, idx), idx, 0.001), idx)
out["B.R5"] = metrics(portfolio(equity("B", idx), idx, 0.001), idx)

# 与主实现比较
res = json.loads((HERE / "results.json").read_text())
mainr = res["main"]
cmp = {}
for name in ["B", "H", "C1", "C2"]:
    for k in ("cagr", "mdd", "sharpe"):
        cmp[f"{name}.main.{k}"] = (out[f"{name}.main"][k], mainr[name][k])
    for wn, key in (("H1", "h1"), ("H2", "h2")):
        cmp[f"{name}.{wn}.cagr"] = (out[f"{name}.{wn}"]["cagr"], mainr[name][key])
        cmp[f"{name}.{wn}.mdd"] = (out[f"{name}.{wn}"]["mdd"], mainr[name][key + "mdd"])
for c in ["C1", "C2"]:
    rows = {r["id"]: r for r in res["gates"][c]["rows"]}
    cmp[f"{c}.R2.cagr"] = (out[f"{c}.R2"]["cagr"], rows["R2"]["cagr"])
    cmp[f"{c}.R2.mdd"] = (out[f"{c}.R2"]["mdd"], rows["R2"]["mdd"])
    cmp[f"{c}.R5.cagr"] = (out[f"{c}.R5"]["cagr"], rows["R5"]["cagr"])
    cmp[f"{c}.R5.bCagr"] = (out["B.R5"]["cagr"], rows["R5"]["bCagr"])
    for half in rows["R1"]["halves"]:
        cmp[f"{c}.R1.{half['half']}.bCagr"] = (out[f"B.{half['half']}"]["cagr"], half["bCagr"])
diffs = {k: abs(a - b) for k, (a, b) in cmp.items()}
mx = max(diffs.values())
rep = {"tolerance": 1e-8, "maxDiff": mx, "n": len(diffs), "ok": mx <= 1e-8, "hiMonths": int(hi[:"2026-08"].sum()), "negMonths": int(neg[:"2026-08"].sum()),
       "values": out, "diffs": diffs}
(HERE / "replication.json").write_text(json.dumps(rep, ensure_ascii=False, indent=1) + "\n")
print({"maxDiff": mx, "n": len(diffs), "ok": mx <= 1e-8, "worst": max(diffs, key=diffs.get)})
if mx > 1e-8:
    raise SystemExit("停止：第二实现与主实现不一致")
