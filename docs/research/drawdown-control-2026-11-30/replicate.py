#!/usr/bin/env python3
"""L-105 第二实现（pandas）：只依据 SPEC.md，不 import modules.py / run.py。

独立读 Ken French 因子 JSON、v2.2 档位 JSON、标普月均价 JSON 与本目录 inputs.json，
重算 B、H、C1、C2、VT3、K 在主窗口 / 两半 / 2015 年起的年化、回撤、夏普，与 C1、C2 的重合率，
与 results.json 比较，最大差 ≤ 1e-8 才算一致。结果写 replication.json。
"""
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
R = HERE.parent
SHARE = {"offense": 1.0, "lean-offense": 0.85, "neutral": 0.70, "lean-defense": 0.50, "defense": 0.30}
COST = 0.0005

ff = pd.DataFrame(json.loads((R / "trend-1871-2026-11-26/inputs/ff-factors.json").read_text())["rows"],
                  columns=["m", "x", "rf"]).set_index("m")
mkt = (ff["x"] + ff["rf"]) / 100
rf = ff["rf"] / 100
tier = pd.Series({r["d"]: r["pageFinal"] for r in json.loads((R / "robustness-2026-11-25/inputs.json").read_text())["realtime"]})
spx = pd.Series(dict(json.loads((R / "macro-significance-2026-11-25/inputs.json").read_text())["price"])).sort_index()
brk = spx < spx.rolling(10).mean()
k_vt = pd.Series({m: v["k"] for m, v in json.loads((HERE / "inputs.json").read_text())["vt3"].items()})


def mrange(a, b):
    return [p.strftime("%Y-%m") for p in pd.period_range(a, b, freq="M")]


def prev(m, k=1):
    return (pd.Period(m, "M") - k).strftime("%Y-%m")


def run(ms, rule):
    """rule(i, m, nav_hist) → 股票比例；nav_hist 是 numpy 数组（含起点 1）。"""
    nav = np.ones(len(ms) + 1)
    ret = np.zeros(len(ms))
    sh = np.zeros(len(ms))
    dm = dc = None
    for i, m in enumerate(ms):
        e = rule(i, m, nav[: i + 1])
        g = e * mkt[m] + (1 - e) * rf[m]
        to = 0.0 if dm is None else abs(e - dm) + abs(1 - e - dc)
        ret[i] = g - COST * to
        dm, dc = e * (1 + mkt[m]) / (1 + g), (1 - e) * (1 + rf[m]) / (1 + g)
        nav[i + 1] = nav[i] * (1 + ret[i])
        sh[i] = e
    return pd.Series(ret, index=ms), sh


def w(m):
    return SHARE[tier[prev(m)]]


def c1_rule():
    st = {"on": False}

    def f(i, m, nav):
        dd = nav[-1] / nav.max() - 1
        if not st["on"] and dd <= -0.10:
            st["on"] = True
        elif st["on"] and dd > -0.05:
            st["on"] = False
        return min(w(m), 0.30) if st["on"] else w(m)
    return f


def c2_rule():
    st = {"q": 1.0, "n": 0}

    def f(i, m, nav):
        # 保护高点：自上次重置以来的净值最高点
        st["q"] = max(st["q"], nav[-1])
        v = nav[-1]
        if v <= 0.8 * st["q"] + 1e-15:
            st["q"] = v
        cap = float(np.clip(5 * (1 - 0.8 * st["q"] / v), 0, 1))
        return min(w(m), cap)
    return f


def stats(r, ms):
    x = r.loc[ms].to_numpy()
    nav = np.cumprod(1 + x)
    peak = np.maximum.accumulate(np.concatenate([[1.0], nav]))[1:]
    ex = x - rf.loc[ms].to_numpy()
    return {"cagr": float(nav[-1] ** (12 / len(x)) - 1), "mdd": float(min(0.0, (nav / peak - 1).min())),
            "sharpe": float(ex.mean() / ex.std(ddof=1) * np.sqrt(12))}


WINDOWS = {"main": mrange("1973-02", "2026-09"), "H1": mrange("1973-02", "1999-11"),
           "H2": mrange("1999-12", "2026-09"), "R6": mrange("2015-01", "2026-09")}
out, diffs = {}, []
ref = json.loads((HERE / "results.json").read_text())
for wn, ms in WINDOWS.items():
    rows = {}
    B, _ = run(ms, lambda i, m, nav: w(m))
    C1, s1 = run(ms, c1_rule())
    C2, s2 = run(ms, c2_rule())
    VT, _ = run(ms, lambda i, m, nav: w(m) * k_vt[prev(m)])
    H = mkt.loc[ms]
    for nm, s in (("B", B), ("H", H), ("C1", C1), ("C2", C2), ("VT3", VT)):
        rows[nm] = stats(s, ms)
    if wn == "main":
        for nm, sh in (("C1", s1), ("C2", s2)):
            a = sh.mean()
            K, _ = run(ms, lambda i, m, nav, a=a: a)
            rows[f"K_{nm}"] = stats(K, ms)
            wv = np.array([w(m) for m in ms])
            dmask = sh < wv - 1e-12
            E = np.array([bool(brk[prev(m)]) or k_vt[prev(m)] < 1 for m in ms])
            rows[f"overlap_{nm}"] = float((dmask & E).sum() / dmask.sum())
    out[wn] = rows
    refw = ref["main"] if wn == "main" else ref["windows"][wn]
    for nm in ("B", "H", "C1", "C2", "VT3"):
        for key in ("cagr", "mdd", "sharpe"):
            diffs.append(abs(rows[nm][key] - refw[nm][key]))
    if wn == "main":
        for nm in ("C1", "C2"):
            for key in ("cagr", "mdd", "sharpe"):
                diffs.append(abs(rows[f"K_{nm}"][key] - ref["comparators"][nm]["K"][key]))
            diffs.append(abs(rows[f"overlap_{nm}"] - ref["increment"][nm]["overlapE"]))

maxdiff = max(diffs)
res = {"n": len(diffs), "maxDiff": float(maxdiff), "ok": bool(maxdiff <= 1e-8), "values": out}
(HERE / "replication.json").write_text(json.dumps(res, ensure_ascii=False, indent=1) + "\n")
print(f"比较 {len(diffs)} 个数字，最大差 {maxdiff:.3e}，{'一致' if maxdiff <= 1e-8 else '不一致'}")
if maxdiff > 1e-8:
    sys.exit(1)
