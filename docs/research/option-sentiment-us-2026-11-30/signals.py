#!/usr/bin/env python3
"""L-080 信号库（只构造信号，不碰任何收益）。diag.py、run.py 共用；replicate.py 不 import 本文件。

定义（SPEC 第 2 节）：
- 月度已实现方差 RV(m) = 252 / N_m × Σ_{m 月内交易日} [ln(P_d / P_{d−1})]² × 10⁴（年化，单位 %²；P 为标普 500 日收盘，
  第一个交易日的收益用上月最后收盘）。
- 隐含方差 IV(m) = VIX(m 月最后一个有值交易日收盘)²（%²）。
- 方差风险溢价 VRP(m) = IV(m) − RV(m)（Bollerslev-Tauchen-Zhou 2009 的「隐含减上月已实现」写法，日收益代替 5 分钟收益）。
- 高位 HI(m)：VRP(m) ≥ 扩张窗口（1990-01 … m，含当月）的 80% 分位（numpy 'linear' 插值），且窗口 ≥ 24 个月；否则为假。
- 负值 NEG(m)：VRP(m) < 0（当月实际波动高于月末期权隐含）。
"""
from __future__ import annotations

import hashlib
import json
import math
from collections import defaultdict
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
INPUTS = HERE / "inputs.json"
INPUTS_SHA = "1fba97e0d38673dafa424c8f000a3dc3078562c34aff20a94dd685e0edcdf56c"
Q, MIN_N = 0.80, 24


def _sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def add_month(d, k):
    y, m = map(int, d.split("-"))
    n = y * 12 + (m - 1) + k
    return f"{n // 12:04d}-{n % 12 + 1:02d}"


def load_raw():
    if _sha(INPUTS) != INPUTS_SHA:
        raise SystemExit("停止：inputs.json SHA 不符")
    I = json.loads(INPUTS.read_text())
    for k, v in I["reuse"].items():
        if _sha(ROOT / v["path"]) != v["sha256"]:
            raise SystemExit(f"停止：{v['path']} SHA 不符")
    G = json.loads((ROOT / I["reuse"]["gsr"]["path"]).read_text())
    DV = json.loads((ROOT / I["reuse"]["dvol"]["path"]).read_text())
    return {"spx": G["daily"]["spx"], "vix": G["daily"]["vix"], "vxo": G["daily"]["vxo"],
            "vxv": DV["daily"]["vxv"], "vix3m": I["daily"]["vix3m"], "skew": I["daily"]["skew"]}


def monthly_rv(spx):
    """{月: 年化已实现方差 %²}，用当月全部交易日的对数收益（首日对上月末）。"""
    acc = defaultdict(list)
    for (d0, p0), (d1, p1) in zip(spx, spx[1:]):
        acc[d1[:7]].append(math.log(p1 / p0) ** 2)
    return {m: 252 / len(v) * sum(v) * 1e4 for m, v in acc.items()}


def month_last(series):
    out = {}
    for d, v in series:
        out[d[:7]] = v  # 序列按日期升序，最后一次覆盖即月末
    return out


def expanding_hi(x: dict, q=Q, min_n=MIN_N):
    ms = sorted(x)
    out, hist = {}, []
    for m in ms:
        hist.append(x[m])
        out[m] = len(hist) >= min_n and x[m] >= float(np.quantile(hist, q))
    return out


def build(raw=None):
    raw = raw or load_raw()
    rv = monthly_rv(raw["spx"])
    vix_m = month_last(raw["vix"])
    vxo_m = month_last(raw["vxo"])
    ms = sorted(m for m in vix_m if m in rv)
    vrp = {m: vix_m[m] ** 2 - rv[m] for m in ms}
    hi = expanding_hi(vrp)
    neg = {m: vrp[m] < 0 for m in ms}
    # 探索用：VXO 版（1986 起）、三个月平均已实现方差版、SKEW、期限结构
    vms = sorted(m for m in vxo_m if m in rv)
    vrp_vxo = {m: vxo_m[m] ** 2 - rv[m] for m in vms}
    rv3 = {m: sum(rv[add_month(m, -k)] for k in range(3)) / 3 for m in ms if all(add_month(m, -k) in rv for k in range(3))}
    vrp_rv3 = {m: vix_m[m] ** 2 - rv3[m] for m in rv3}
    skew_m = month_last(raw["skew"])
    # 期限结构：月末 VIX / VIX3M（2007-12 至 2009-09 用 FRED VXVCLS，之后用 Cboe VIX3M）
    vxv_m = month_last(raw["vxv"])
    v3_m = month_last(raw["vix3m"])
    long_m = {**vxv_m, **v3_m}
    ts = {m: vix_m[m] / long_m[m] for m in sorted(long_m) if m in vix_m}
    return {"months": ms, "rv": rv, "vix": vix_m, "vrp": vrp, "HI": hi, "NEG": neg,
            "vrp_vxo": vrp_vxo, "vrp_rv3": vrp_rv3, "skew": skew_m, "ts": ts}


def window_months(sig: dict, lo: int, hi: int):
    """信号月 s 为真 → 收益月 s+lo … s+hi。"""
    return {add_month(s, k) for s, v in sig.items() if v for k in range(lo, hi + 1)}
