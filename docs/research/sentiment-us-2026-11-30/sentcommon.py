#!/usr/bin/env python3
"""L-097 共用：情绪读数的构造（只用读数本身，不含任何收益）。

- Baker-Wurgler 五个代理按其 README 的变换（pdnd 取 t−12；ripo 取过去 12 个月 nipo 加权平均后再取 t−12；
  nipo 取过去 12 个月合计；cefd、s 取当月），记为 X(m) ∈ R⁵。
- **递归情绪指数** S_rec：每个月 m 只用 [首个完整月 … m] 的数据，把五个代理标准化（窗口均值、样本标准差），
  取相关矩阵第一主成分；符号按 BW 的理论方向（pdnd −、ripo +、nipo +、cefd −、s +）定，使载荷与该方向向量的
  内积为正。S_rec(m) = 载荷(m) · z(m)。
- **递归分位** pct(m)：用同一载荷(m) 给窗口内每个月打分，pct(m) = #{窗口内得分 ≤ 得分(m)} / 窗口月数。
  窗口 ≥ MIN_N = 120 个月才计算。
- 一般序列的扩张分位 pct_exp(x)：同口径（含当月，≤ 计数），≥ min_n 个观测才计算。
- AAII（站内已展示，只作描述 / 探索）：月内各周读数的算术平均（看多、看空、多空差）。
- 密歇根 ICS：月度值。
"""
from __future__ import annotations

import hashlib
import json
import sys
from pathlib import Path

import numpy as np

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
INP = HERE / "inputs"
SHA = {
    "bw.json": "89342580e983c8c354e6ce10e55f67d0777fbc876f186cb3f1fac9c01d08c6aa",
    "umich.json": "06ce47e546623cdf112615823dffd9186e80d93e81df89e32222871a4e1ea5fe",
    "aaii_weekly.json": "d911fcecbfaf57023214f8d852095c7c5ab464e92186462c6cba174eb27d855a",
}
PROXIES = ["pdnd", "ripo", "nipo", "cefd", "s"]
SIGN = np.array([-1.0, 1.0, 1.0, -1.0, 1.0])
MIN_N = 120


def stop(msg):
    raise SystemExit(f"停止：{msg}")


def add_month(d, k):
    y, m = map(int, d.split("-"))
    n = y * 12 + (m - 1) + k
    return f"{n // 12:04d}-{n % 12 + 1:02d}"


def _load(name):
    p = INP / name
    got = hashlib.sha256(p.read_bytes()).hexdigest()
    if got != SHA[name]:
        stop(f"{p} SHA {got} ≠ {SHA[name]}")
    return json.loads(p.read_text())


def bw_raw():
    d = _load("bw.json")
    cols = d["meta"]["columns"]
    return {r[0]: dict(zip(cols[1:], r[1:])) for r in d["rows"]}


def bw_proxies(raw=None):
    """返回 {月: np.array(5)}，只含五个变换后代理都有值的月份（连续段）。"""
    raw = raw or bw_raw()
    ms = sorted(raw)
    out = {}
    for m in ms:
        def g(k, mm):
            v = raw.get(mm, {}).get(k)
            return v

        pd = g("pdnd", add_month(m, -12))
        # ripo：t−12 月的「过去 12 个月 nipo 加权平均 ripo」
        base = add_month(m, -12)
        num = den = 0.0
        ok = True
        for k in range(12):
            mm = add_month(base, -k)
            r, n = g("ripo", mm), g("nipo", mm)
            if n is None:
                ok = False
                break
            if n > 0 and r is not None:  # 个别月份 nipo > 0 但 ripo 缺（如 1987-12），该月不计入加权
                num += r * n
                den += n
        ri = num / den if ok and den > 0 else None
        nsum = 0.0
        for k in range(12):
            n = g("nipo", add_month(m, -k))
            if n is None:
                nsum = None
                break
            nsum += n
        ce, s = g("cefd", m), g("s", m)
        vals = [pd, ri, nsum, ce, s]
        if all(v is not None for v in vals):
            out[m] = np.array(vals, dtype=float)
    keys = sorted(out)
    # 要求连续
    for a, b in zip(keys, keys[1:]):
        if add_month(a, 1) != b:
            stop(f"代理月份不连续：{a} → {b}")
    return out


def pca(Xw):
    """Xw: (n, 5) 窗口矩阵 → (载荷, 均值, 标准差)。"""
    mu = Xw.mean(axis=0)
    sd = Xw.std(axis=0, ddof=1)
    Z = (Xw - mu) / sd
    C = np.corrcoef(Z, rowvar=False)
    w, V = np.linalg.eigh(C)
    v = V[:, int(np.argmax(w))]
    if float(v @ SIGN) < 0:
        v = -v
    return v, mu, sd, float(w.max() / w.sum())


def recursive_sent(X=None, min_n=MIN_N):
    """返回 {"months": 全部代理月份, "S": {m: S_rec}, "pct": {m: 递归分位}, "load": {m: 载荷列表}}。"""
    X = X or bw_proxies()
    ms = sorted(X)
    A = np.vstack([X[m] for m in ms])
    S, P, L = {}, {}, {}
    for i in range(min_n - 1, len(ms)):
        v, mu, sd, _ = pca(A[: i + 1])
        sc = ((A[: i + 1] - mu) / sd) @ v
        S[ms[i]] = float(sc[-1])
        P[ms[i]] = float(np.mean(sc <= sc[-1] + 1e-12))
        L[ms[i]] = v.tolist()
    return {"months": ms, "S": S, "pct": P, "load": L}


def full_sample_sent(X=None):
    X = X or bw_proxies()
    ms = sorted(X)
    A = np.vstack([X[m] for m in ms])
    v, mu, sd, share = pca(A)
    sc = ((A - mu) / sd) @ v
    return {m: float(x) for m, x in zip(ms, sc)}, v.tolist(), share


def pct_exp(x: dict, min_n=MIN_N):
    ms = sorted(x)
    out, hist = {}, []
    for m in ms:
        hist.append(x[m])
        if len(hist) >= min_n:
            a = np.array(hist)
            out[m] = float(np.mean(a <= x[m] + 1e-12))
    return out


def aaii_monthly():
    d = _load("aaii_weekly.json")
    acc = {}
    for day, bull, bear in d["rows"]:
        acc.setdefault(day[:7], []).append((bull, bear))
    out = {}
    for m, v in sorted(acc.items()):
        bu = sum(a for a, _ in v) / len(v)
        be = sum(b for _, b in v) / len(v)
        out[m] = {"bull": bu, "bear": be, "spread": bu - be, "n": len(v)}
    return out


def umich_monthly():
    d = _load("umich.json")
    return {m: v for m, v in d["rows"]}


def published(col):
    raw = bw_raw()
    return {m: r[col] for m, r in raw.items() if r[col] is not None}
