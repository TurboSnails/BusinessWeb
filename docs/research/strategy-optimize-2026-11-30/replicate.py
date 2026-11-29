#!/usr/bin/env python3
"""L-077 第二实现（简短）：只依据 SPEC.md，用 pandas 向量化独立重算 B、H、K1、K2 的主窗口与两半。

不 import modules.py / run.py；S1 直接读 L-037 入库序列，管理期货由 AQR 原始 xlsx 重建。
用法：research-py/.venv/bin/python -I docs/research/strategy-optimize-2026-11-30/replicate.py
输出：replication.json（与 results.json 逐项比较，差 ≤ 1e-8 为一致）。
"""
import json
import sys
from pathlib import Path

sys.dont_write_bytecode = True
import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
RS = ROOT / "docs/research"

ff = pd.DataFrame(json.loads((RS / "trend-1871-2026-11-26/inputs/ff-factors.json").read_text())["rows"], columns=["m", "x", "rf"]).set_index("m")
mkt, rf = (ff.x + ff.rf) / 100, ff.rf / 100
tiers = pd.Series({r["d"]: r["pageFinal"] for r in json.loads((RS / "robustness-2026-11-25/inputs.json").read_text())["realtime"]})
share = tiers.map({"offense": 1.0, "lean-offense": 0.85, "neutral": 0.70, "lean-defense": 0.50, "defense": 0.30})
idx_all = pd.period_range("1926-07", "2026-09", freq="M").strftime("%Y-%m")
share = share.reindex(idx_all)
w = share.shift(1)  # 收益月 t 用信号月 t−1

sec = json.loads((RS / "sector-rotation-2026-11-26/results.json").read_text())["series"]
sec = pd.Series(sec["S1"], index=sec["months"])

x = pd.read_excel(ROOT / "data-raw/managed-futures/raw/aqr-Time-Series-Momentum-Factors-Monthly.xlsx", sheet_name=0, header=None)
hdr = x.index[x.iloc[:, 1].astype(str).eq("TSMOM")][0]
body = x.iloc[hdr + 1:, :2].dropna()
body = body[pd.to_datetime(body.iloc[:, 0], errors="coerce").notna()]
ts = pd.Series(body.iloc[:, 1].astype(float).values, index=pd.to_datetime(body.iloc[:, 0]).dt.strftime("%Y-%m"))
sd = ts.shift(1).rolling(60, min_periods=24).std(ddof=1) * np.sqrt(12)
k = np.minimum(3.0, 0.10 / sd)
mf = (rf.reindex(ts.index) + k * ts - 0.015 / 12).loc["1987-01":"2026-05"]

main = pd.period_range("1987-01", "2026-05", freq="M").strftime("%Y-%m")


def port(weights: pd.DataFrame, rets: pd.DataFrame, cost=0.0005) -> pd.Series:
    R = rets.loc[weights.index, weights.columns]
    g = (weights * R).sum(axis=1)
    drift = (weights.shift(1) * (1 + R.shift(1))).div(1 + g.shift(1), axis=0)
    to = (weights - drift).abs().sum(axis=1)
    to.iloc[0] = 0.0
    return g - cost * to


rets = pd.DataFrame({"MKT": mkt, "CASH": rf, "SEC": sec, "MF": mf}).reindex(main)
ww = w.reindex(main)
s = np.minimum(0.15, 1 - ww)
series = {
    "B": port(pd.DataFrame({"MKT": ww, "CASH": 1 - ww}), rets),
    "H": mkt.reindex(main),
    "K1": port(pd.DataFrame({"SEC": ww, "CASH": 1 - ww}), rets),
    "K2": port(pd.DataFrame({"SEC": ww, "MF": s, "CASH": 1 - ww - s}), rets),
}


def stat(r: pd.Series) -> dict:
    nav = (1 + r).cumprod()
    peak = np.maximum(nav.cummax(), 1.0)
    ex = r - rf.reindex(r.index)
    return {"cagr": float(nav.iloc[-1] ** (12 / len(r)) - 1), "mdd": float((nav / peak - 1).min()),
            "sharpe": float(ex.mean() / ex.std(ddof=1) * np.sqrt(12))}


out = {}
for name, r in series.items():
    out[name] = {"main": stat(r), "h1": stat(r.loc["1987-01":"2006-09"]), "h2": stat(r.loc["2006-10":"2026-05"])}

res = json.loads((HERE / "results.json").read_text())
prim = {"B": res["main"]["B"], "H": res["main"]["H"], "K1": res["main"]["K1"], "K2": res["main"]["K2"]}
diffs = []
for n in prim:
    for f in ("cagr", "mdd", "sharpe"):
        diffs.append(abs(out[n]["main"][f] - prim[n][f]))
    for h in ("h1", "h2"):
        src = res["gates"]["K1"]["halves"][h]
        ref = {"B": src["B"], "H": src["H"], "K1": src["cand"], "K2": res["gates"]["K2"]["halves"][h]["cand"]}[n]
        for f in ("cagr", "mdd", "sharpe"):
            diffs.append(abs(out[n][h][f] - ref[f]))
rep = {"note": "第二实现（pandas，只依据 SPEC），与 results.json 比较", "values": out, "maxDiff": max(diffs), "pass": max(diffs) <= 1e-8}
(HERE / "replication.json").write_text(json.dumps(rep, ensure_ascii=False, indent=1) + "\n")
print(json.dumps({"maxDiff": rep["maxDiff"], "pass": rep["pass"]}))
