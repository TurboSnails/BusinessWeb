#!/usr/bin/env python3
"""L-078 第二实现（SPEC 第 7 节）：pandas 向量化，只依据 SPEC.md，不 import modules.py / r2common.py / run.py。

从原始输入独立重算：Ken French 大盘与现金、v2.2 档位、AQR TSMOM → 管理期货、标普日收盘 → L-074 信号 S 与月末趋势 T，
再算 B、H、R1、R2 主窗口与两半的年化、回撤、夏普，并与 results.json 比较（容差 1e-8）。
用法：research-py/.venv/bin/python -I docs/research/strategy-optimize-r2-2026-11-30/replicate.py
输出：同目录 replication.json（只含汇总统计）。
"""
import json
import sys
from pathlib import Path

import numpy as np
import openpyxl
import pandas as pd

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
RS = ROOT / "docs/research"

# ---------------- 原始输入
ff = json.loads((RS / "trend-1871-2026-11-26/inputs/ff-factors.json").read_text())
ffd = pd.DataFrame(ff["rows"], columns=["m", "mktrf", "rf"]).set_index("m")
mkt = (ffd["mktrf"] + ffd["rf"]) / 100
rf = ffd["rf"] / 100

share_map = {"offense": 1.0, "lean-offense": 0.85, "neutral": 0.70, "lean-defense": 0.50, "defense": 0.30}
rt = json.loads((RS / "robustness-2026-11-25/inputs.json").read_text())["realtime"]
tier_share = pd.Series({r["d"]: share_map[r["pageFinal"]] for r in rt})

wb = openpyxl.load_workbook(ROOT / "data-raw/managed-futures/raw/aqr-Time-Series-Momentum-Factors-Monthly.xlsx",
                            read_only=True, data_only=True)
rows, started = [], False
for row in wb.worksheets[0].iter_rows(values_only=True):
    if not started:
        started = bool(row) and len(row) > 1 and row[1] == "TSMOM"
        continue
    if row and hasattr(row[0], "strftime") and isinstance(row[1], (int, float)):
        rows.append((row[0].strftime("%Y-%m"), float(row[1])))
ts = pd.Series(dict(rows)).sort_index()
ts = ts[(ts.index >= "1985-01") & (ts.index <= "2026-05")]
vol60 = ts.rolling(60, min_periods=1).std(ddof=1).shift(1) * np.sqrt(12)  # 只用 t 之前的月份（至多 60 个）
kk = np.minimum(3.0, 0.10 / vol60)
mf = (rf.reindex(ts.index) + kk * ts - 0.015 / 12).loc["1987-01":"2026-05"]

# ---------------- 标普日收盘 → 信号
g = json.loads((RS / "gsr-vix-bottom-2026-11-29/inputs.json").read_text())
px = pd.DataFrame(g["daily"]["spx"], columns=["d", "c"])
px["m"] = px["d"].str[:7]
lr = np.log(px["c"]).diff()
px["s20"] = lr.rolling(20).std(ddof=1) * np.sqrt(252) * 100
px["dd"] = px["c"] / px["c"].rolling(252, min_periods=1).max() - 1
mon = px.groupby("m").agg(rv=("s20", "mean"), ddmin=("dd", "min"), close=("c", "last"), s20last=("s20", "last"),
                          s20max=("s20", "max"))
rvv = mon["rv"].dropna()
prv = {}
vals = rvv.to_numpy()
for k, m in enumerate(rvv.index):
    w = vals[max(0, k - 119):k + 1]
    if len(w) >= 60:
        prv[m] = float((w <= vals[k]).mean())
mon["prv"] = pd.Series(prv)
mon["panic"] = (mon["prv"].fillna(0) >= 0.90).astype(float).rolling(6, min_periods=1).max() > 0
mon["deep"] = (mon["ddmin"].fillna(0) <= -0.15).astype(float).rolling(6, min_periods=1).max() > 0
mon["fade"] = mon["s20last"] <= 0.60 * mon["s20max"].rolling(6, min_periods=1).max()
mon["trend"] = mon["close"] >= mon["close"].rolling(10).mean()
mon["S"] = mon["panic"] & mon["deep"] & mon["fade"] & mon["trend"]
sig = [m for m in mon.index[mon["S"]] if "1972-01" <= m <= "2026-10"]


def shift(m, k):
    p = pd.Period(m, "M") + k
    return f"{p.year:04d}-{p.month:02d}"


def months(a, b):
    return [f"{p.year:04d}-{p.month:02d}" for p in pd.period_range(a, b, freq="M")]


MAIN = months("1987-01", "2026-05")
H1, H2 = months("1987-01", "2006-09"), months("2006-10", "2026-05")
win = {shift(s, k) for s in sig for k in range(1, 7)}
refill = pd.Series({t: (t in win) and bool(mon.loc[shift(t, -1), "trend"]) for t in MAIN})
w = pd.Series({t: tier_share[shift(t, -1)] for t in MAIN})
e = w.where(~refill, 1.0)


def portfolio(W, Rm, cost=0.0005):
    W, Rm = W.to_numpy(), Rm.to_numpy()
    gross = (W * Rm).sum(1)
    drift = W * (1 + Rm) / (1 + gross)[:, None]
    to = np.concatenate([[0.0], np.abs(W[1:] - drift[:-1]).sum(1)])
    return pd.Series(gross - cost * to, index=MAIN)


Rm = pd.DataFrame({"MKT": mkt.reindex(MAIN), "MF": mf.reindex(MAIN), "CASH": rf.reindex(MAIN)})
s_r2 = np.minimum(0.15, 1 - e)
series = {
    "B": portfolio(pd.DataFrame({"MKT": w, "MF": 0.0, "CASH": 1 - w}), Rm),
    "H": mkt.reindex(MAIN),
    "R1": portfolio(pd.DataFrame({"MKT": e, "MF": 0.0, "CASH": 1 - e}), Rm),
    "R2": portfolio(pd.DataFrame({"MKT": e, "MF": s_r2, "CASH": 1 - e - s_r2}), Rm),
}


def stats(r, ms):
    r = r.loc[ms]
    nav = (1 + r).cumprod()
    ex = r - rf.reindex(ms)
    return {"cagr": float(nav.iloc[-1] ** (12 / len(r)) - 1),
            "mdd": float((nav / np.maximum(nav.cummax(), 1.0) - 1).min()),
            "sharpe": float(ex.mean() / ex.std(ddof=1) * np.sqrt(12))}


out = {k: {wn: stats(s, ms) for wn, ms in (("main", MAIN), ("h1", H1), ("h2", H2))} for k, s in series.items()}
mainres = json.loads((HERE / "results.json").read_text())
diffs = []
for k in series:
    for wn in ("main", "h1", "h2"):
        ref = mainres["main"][k] if wn == "main" else (mainres["gates"]["R1"]["halves"][wn]["B" if k == "B" else "H" if k == "H" else "cand"]
                                                       if k in ("B", "H", "R1") else mainres["gates"]["R2"]["halves"][wn]["cand"])
        for f in ("cagr", "mdd", "sharpe"):
            diffs.append(abs(out[k][wn][f] - ref[f]))
rep = {"note": "第二实现（pandas，独立重算信号与管理期货）；只含汇总统计", "signalMonths": len(sig),
       "refillMonthsMain": int(refill.sum()), "stats": out, "maxDiff": max(diffs), "tolerance": 1e-8,
       "ok": max(diffs) <= 1e-8}
(HERE / "replication.json").write_text(json.dumps(rep, ensure_ascii=False, indent=1))
print(json.dumps({"signalMonths": len(sig), "refill": int(refill.sum()), "maxDiff": max(diffs), "ok": rep["ok"]}))
if not rep["ok"]:
    raise SystemExit("第二实现与主实现不一致")
