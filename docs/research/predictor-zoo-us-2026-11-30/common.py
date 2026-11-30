#!/usr/bin/env python3
"""L-090 共用：读冻结输入（核对 SHA）、按 SPEC 第 1 节构造 14 个宏观预测变量与 8 个技术信号、危机段算法。

本文件随预注册一起冻结：只取数、构造变量，**不做任何回归、预测或收益计算**。
预测引擎与组合在 run.py（主实现）与 replicate.py（第二实现，不 import 本文件）。

记号：信号月 m 的读数 x[m] = 月末 m 已能拿到的值（已按发布滞后后移）；
收益月 t 的预测用 x[t−1]，回归样本为 {(x[s−1], y[s]) : FIT0 ≤ s ≤ t−1}。
"""
from __future__ import annotations

import csv
import hashlib
import json
import math
import sys
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
R = ROOT / "docs/research"

CSV = HERE / "inputs/gw-monthly-2025.csv"
FF = R / "trend-1871-2026-11-26/inputs/ff-factors.json"
TIERS = R / "robustness-2026-11-25/inputs.json"
SHA = {
    "csv": "e1b203c0919f2bf6a339fff3f24e57bcf6e4ae30db0cfd3ef027c3f275b4443f",
    "ff": "018909a848fe11e6439f7799e2b4d989783f92b763de06d8191be288a2a629e8",
    "tiers": "701bfabf4fdd329964304a5f1f6a0504ef2ea4bce2e956a7fd5fb57c3c1e7d41",
}

FIT0 = "1927-02"          # 回归与历史均值的第一个收益月（ntis 滞后一个月后 1927-01 起有读数）
OOS0, OOS1 = "1950-01", "2025-12"   # 描述用的样本外预测月
PERIODS = {"P1": ("1950-01", "1999-12"), "P2": ("2000-01", "2014-12"), "P3": ("2015-01", "2025-12"), "ALL": ("1950-01", "2025-12")}
MAIN = ("1973-02", "2026-01")      # 组合主窗口（收益月）；2026-01 用 2025-12 月末的读数
CRISIS_TH = -0.15

MACRO = ["dp", "dy", "ep", "de", "svar", "bm", "ntis", "tbl", "lty", "ltr", "tms", "dfy", "dfr", "infl"]
TECH = ["ma_1_9", "ma_1_12", "ma_2_9", "ma_2_12", "ma_3_9", "ma_3_12", "mom_9", "mom_12"]
ALLVARS = MACRO + TECH
# 理论符号（Campbell-Thompson 限制用）：斜率符号与此不同时预测取历史均值
SIGN = {"dp": 1, "dy": 1, "ep": 1, "de": 1, "svar": 1, "bm": 1, "ntis": -1, "tbl": -1, "lty": -1, "ltr": 1, "tms": 1,
        "dfy": 1, "dfr": 1, "infl": -1, **{k: 1 for k in TECH}}
# 发布滞后（月）：严格口径（主）与 GW 原口径（探索 X12）
LAG_STRICT = {"D12": 3, "E12": 3, "b/m": 1, "ntis": 1, "infl": 1}
LAG_GW = {"D12": 0, "E12": 0, "b/m": 0, "ntis": 0, "infl": 1}

SHARE = {"offense": 1.0, "lean-offense": 0.85, "neutral": 0.70, "lean-defense": 0.50, "defense": 0.30}
LADDER = ["defense", "lean-defense", "neutral", "lean-offense", "offense"]


def stop(msg):
    raise SystemExit(f"停止：{msg}")


def sha256(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def check_sha():
    for k, p in (("csv", CSV), ("ff", FF), ("tiers", TIERS)):
        got = sha256(p)
        if got != SHA[k]:
            stop(f"{p} SHA {got} ≠ {SHA[k]}")


def add_month(d, k):
    y, m = map(int, d.split("-"))
    n = y * 12 + (m - 1) + k
    return f"{n // 12:04d}-{n % 12 + 1:02d}"


def months(a, b):
    out, d = [], a
    while d <= b:
        out.append(d)
        d = add_month(d, 1)
    return out


def load_raw():
    rows = {}
    with open(CSV, newline="") as f:
        for rec in csv.DictReader(f):
            rows[rec["month"]] = {k: (float(v) if v != "" else None) for k, v in rec.items() if k != "month"}
    return rows


def target(raw):
    """y[t] = ln(1 + CRSP 标普 500 含息月收益) − ln(1 + Rfree)。"""
    return {m: math.log(1 + r["CRSP_SPvw"]) - math.log(1 + r["Rfree"]) for m, r in raw.items()
            if r["CRSP_SPvw"] is not None and r["Rfree"] is not None}


def predictors(raw, lag=None):
    """信号月 m 的 14 个宏观变量 + 8 个技术信号（只在所有所需原始值都在时给出）。"""
    lag = LAG_STRICT if lag is None else lag
    ms = sorted(raw)

    def g(col, m, extra=0):
        k = add_month(m, -(lag.get(col, 0) + extra))
        r = raw.get(k)
        return None if r is None else r[col]

    out = {v: {} for v in ALLVARS}
    for m in ms:
        P, P1 = g("Index", m), g("Index", m, 1)
        D, E = g("D12", m), g("E12", m)
        vals = {}
        if None not in (D, P):
            vals["dp"] = math.log(D) - math.log(P)
        if None not in (D, P1):
            vals["dy"] = math.log(D) - math.log(P1)
        if None not in (E, P):
            vals["ep"] = math.log(E) - math.log(P)
        if None not in (D, E):
            vals["de"] = math.log(D) - math.log(E)
        for v, col in (("svar", "svar"), ("bm", "b/m"), ("ntis", "ntis"), ("tbl", "tbl"), ("lty", "lty"), ("ltr", "ltr"), ("infl", "infl")):
            x = g(col, m)
            if x is not None:
                vals[v] = x
        lty, tbl, baa, aaa, corpr, ltr = g("lty", m), g("tbl", m), g("BAA", m), g("AAA", m), g("corpr", m), g("ltr", m)
        if None not in (lty, tbl):
            vals["tms"] = lty - tbl
        if None not in (baa, aaa):
            vals["dfy"] = baa - aaa
        if None not in (corpr, ltr):
            vals["dfr"] = corpr - ltr
        # 技术信号（Neely-Rapach-Tu-Zhou 2014 式 (4)–(6)，价格 = 月末标普 500 指数，无滞后）
        hist = [raw.get(add_month(m, -k), {}).get("Index") for k in range(13)]
        if all(h is not None for h in hist):
            for s in (1, 2, 3):
                for L in (9, 12):
                    vals[f"ma_{s}_{L}"] = 1.0 if sum(hist[:s]) / s >= sum(hist[:L]) / L else 0.0
            vals["mom_9"] = 1.0 if hist[0] >= hist[9] else 0.0
            vals["mom_12"] = 1.0 if hist[0] >= hist[12] else 0.0
        for v, x in vals.items():
            out[v][m] = x
    return out


def shtint(raw):
    """探索：GWZ 文件的全样本去趋势卖空兴趣（含前视），信号月 m 用 m 的值。"""
    return {m: r["shtint_fullsample"] for m, r in raw.items() if r["shtint_fullsample"] is not None}


def load_portfolio():
    """Ken French 大盘（Mkt−RF + RF）与 RF（小数），v2.2 实时档位（信号月 → 档位）。"""
    ff = json.loads(FF.read_text())
    MKT = {m: (x + rf) / 100 for m, x, rf in ff["rows"]}
    RF = {m: rf / 100 for m, x, rf in ff["rows"]}
    TIER = {r["d"]: r["pageFinal"] for r in json.loads(TIERS.read_text())["realtime"]}
    return MKT, RF, TIER


def shift_tier(tier, k):
    i = min(max(LADDER.index(tier) + k, 0), len(LADDER) - 1)
    return LADDER[i]


def crisis_segments(series, ms, th=CRISIS_TH):
    """（与 L-079 common.crisis_segments 相同）按持有大盘的月末净值（起点 1）划危机段：
    从一个高点起回撤首次 ≤ th 记为一段，谷底取重回该高点之前（或窗口末）的最低点。
    返回 [(高点月或 None, 谷底月)]；段内收益月 = 高点后一月 … 谷底月。"""
    V, idx = [1.0], [None]
    for t in ms:
        V.append(V[-1] * (1 + series[t]))
        idx.append(t)
    segs, i, n = [], 0, len(V)
    pk = 0
    while i < n - 1:
        i += 1
        if V[i] >= V[pk]:
            pk = i
            continue
        if V[i] / V[pk] - 1 <= th:
            j, tr = i, i
            while j < n and V[j] < V[pk]:
                if V[j] < V[tr]:
                    tr = j
                j += 1
            segs.append((idx[pk], idx[tr]))
            if j >= n:
                break
            pk, i = j, j
    return segs


if __name__ == "__main__":
    check_sha()
    raw = load_raw()
    X = predictors(raw)
    y = target(raw)
    info = {v: [min(X[v]), max(X[v]), len(X[v])] for v in ALLVARS}
    need = months(add_month(FIT0, -1), OOS1)
    missing = {v: [m for m in need if m not in X[v]][:3] for v in ALLVARS}
    print(json.dumps({"y": [min(y), max(y), len(y)], "vars": info, "missingInFitWindow": {k: v for k, v in missing.items() if v}}, ensure_ascii=False))
