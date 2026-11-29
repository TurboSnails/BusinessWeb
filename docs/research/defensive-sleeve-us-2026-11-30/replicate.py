#!/usr/bin/env python3
"""L-085 第二实现（pandas）：只依据 SPEC.md，从原始文件独立读数、独立计算 ρ、π、管理期货、权重与组合，
不 import modules.py / dscommon.py / r2common.py / run.py。与主实现 results.json 比较，差 ≤ 1e-8 记 ok。

用法：research-py/.venv/bin/python -I docs/research/defensive-sleeve-us-2026-11-30/replicate.py
输出：replication.json（只含汇总统计）。
"""
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
R = ROOT / "docs/research"
AQR = ROOT / "data-raw/managed-futures/raw/aqr-Time-Series-Momentum-Factors-Monthly.xlsx"
if not AQR.exists():
    AQR = Path("/Users/hassan/AndroidStudioProjects/WebWS/BusinessWeb/data-raw/managed-futures/raw/aqr-Time-Series-Momentum-Factors-Monthly.xlsx")

P = lambda s: pd.Period(s, "M")  # noqa: E731

# ---------------- 原始数据
ff = pd.DataFrame(json.loads((R / "trend-1871-2026-11-26/inputs/ff-factors.json").read_text())["rows"], columns=["m", "x", "rf"])
ff.index = pd.PeriodIndex(ff.m, freq="M")
rf = ff.rf / 100
mkt = (ff.x + ff.rf) / 100

tiers = pd.Series({P(r["d"]): r["pageFinal"] for r in json.loads((R / "robustness-2026-11-25/inputs.json").read_text())["realtime"]})
share = tiers.map({"offense": 1.0, "lean-offense": 0.85, "neutral": 0.70, "lean-defense": 0.50, "defense": 0.30})

bd = pd.read_csv(ROOT / "research-py/data/processed/bond5_daily.csv").dropna(subset=["ret"])
bd["m"] = pd.PeriodIndex(bd.date.str[:7], freq="M")
bond = bd.groupby("m").ret.apply(lambda s: float(np.prod(1 + s.values) - 1))

gd = pd.read_csv(ROOT / "research-py/data/processed/gold_daily.csv")
gd["m"] = pd.PeriodIndex(gd.date.str[:7], freq="M")
gold = gd.groupby("m").price.last().pct_change().dropna()

cpi = pd.read_csv(ROOT / "research-py/data/processed/cpi_monthly.csv")
cpi = pd.Series(cpi.cpi.values, index=pd.PeriodIndex(cpi.month, freq="M"))

raw = pd.read_excel(AQR, sheet_name=0, header=None)
hdr = raw.index[raw.iloc[:, 1].astype(str).eq("TSMOM")][0]
body = raw.iloc[hdr + 1:, [0, 1]].dropna()
body = body[pd.to_datetime(body.iloc[:, 0], errors="coerce").notna()]
ts = pd.Series(body.iloc[:, 1].astype(float).values, index=pd.PeriodIndex(pd.to_datetime(body.iloc[:, 0]), freq="M"))


def mf_series(fee):
    out = {}
    for t in pd.period_range("1987-01", "2026-05", freq="M"):
        hist = ts[ts.index < t].iloc[-60:]
        k = min(3.0, 0.10 / (hist.std(ddof=1) * np.sqrt(12)))
        out[t] = rf[t] + k * ts[t] - fee / 12
    return pd.Series(out)


# ---------------- 状态（信号月 m）
rho = pd.concat([mkt, bond], axis=1, keys=["s", "b"]).dropna().rolling(36).corr().xs("s", level=1)["b"]
pi = {}
for m in pd.period_range("1965-01", "2026-11", freq="M"):
    for back in (1, 2, 3):
        a, b = m - back, m - back - 12
        if a in cpi.index and b in cpi.index:
            pi[m] = cpi[a] / cpi[b] - 1
            break
pi = pd.Series(pi)


def sleeves(mult):
    return {"MKT": mkt, "CASH": rf, "BOND": bond - mult * 0.0015 / 12, "GOLD": gold - mult * 0.0040 / 12, "MF": mf_series(0.015 * mult)}


def simulate(months, weights, sl, cost):
    keys = ["MKT", "CASH", "BOND", "GOLD", "MF"]
    W = weights.reindex(columns=keys).fillna(0.0).loc[months].values
    Rm = np.column_stack([sl[k].reindex(months).fillna(0.0).values for k in keys])
    gross = (W * Rm).sum(1)
    drift = W[:-1] * (1 + Rm[:-1]) / (1 + gross[:-1])[:, None]
    tc = np.concatenate([[0.0], cost * np.abs(W[1:] - drift).sum(1)])
    return pd.Series(gross - tc, index=months)


def weights(months, kind, lag):
    sig = months - lag
    w = share.reindex(sig).values
    n = 1 - w
    if kind == "B":
        on = np.zeros(len(months), bool)
        return pd.DataFrame({"MKT": w, "CASH": n}, index=months)
    if kind == "C1":
        on = (rho.reindex(sig) < 0).values
    else:
        on = (pi.reindex(sig) <= 0.03).values
    return pd.DataFrame({"MKT": w, "BOND": np.where(on, n, 0.0), "MF": np.where(on, 0.0, n / 2), "GOLD": np.where(on, 0.0, n / 2)}, index=months)


def stats(r):
    v = (1 + r).cumprod()
    ex = r - rf.reindex(r.index)
    return {"cagr": float(v.iloc[-1] ** (12 / len(r)) - 1),
            "mdd": float(min(0.0, (v / np.maximum.accumulate(np.concatenate([[1.0], v.values]))[1:] - 1).min())),
            "sharpe": float(ex.mean() / ex.std(ddof=1) * np.sqrt(12))}


MAIN = pd.period_range("1987-01", "2026-05", freq="M")
H1, H2 = pd.period_range("1987-01", "2006-09", freq="M"), pd.period_range("2006-10", "2026-05", freq="M")
S1, S2 = sleeves(1.0), sleeves(2.0)
mine = {}
for kind in ("B", "C1", "C2"):
    for wn, ms in (("main", MAIN), ("h1", H1), ("h2", H2)):
        mine[f"{kind}.{wn}"] = stats(simulate(ms, weights(ms, kind, 1), S1, 0.0005))
    mine[f"{kind}.late"] = stats(simulate(MAIN, weights(MAIN, kind, 2), S1, 0.0005))
    mine[f"{kind}.cost2"] = stats(simulate(MAIN, weights(MAIN, kind, 1), S2, 0.001))

res = json.loads((HERE / "results.json").read_text())
ref = {}
for kind in ("B", "C1", "C2"):
    ref[f"{kind}.main"] = res["main"][kind]
for c in ("C1", "C2"):
    g = res["gates"][c]
    for h in ("h1", "h2"):
        ref[f"{c}.{h}"] = g["halves"][h]["cand"]
        ref[f"B.{h}"] = g["halves"][h]["B"]
    ref[f"{c}.late"], ref["B.late"] = g["late"]["cand"], g["late"]["B"]
    ref[f"{c}.cost2"], ref["B.cost2"] = g["cost2"]["cand"], g["cost2"]["B"]
diffs = {k: max(abs(mine[k][f] - ref[k][f]) for f in ("cagr", "mdd", "sharpe")) for k in mine}
mx = max(diffs.values())
out = {"study": "L-085", "method": "pandas 独立实现（不 import 主实现与共用模块）", "items": len(diffs) * 3, "maxDiff": mx,
       "ok": mx <= 1e-8, "diffs": diffs, "values": mine}
(HERE / "replication.json").write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
print("items", len(diffs) * 3, "maxDiff", mx, "ok", mx <= 1e-8)
for k, v in diffs.items():
    if v > 1e-8:
        print("  差", k, v, mine[k], {f: ref[k][f] for f in ("cagr", "mdd", "sharpe")})
