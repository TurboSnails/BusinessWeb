#!/usr/bin/env python3
"""L-132 共用：在 L-077 统一月末口径（`strategy-optimize-2026-11-30/modules.py`）上构造本研究要用的新序列与信号。

- 主仓库才有的未入库文件（AQR 原始表、5 年期国债与黄金日线）在 worktree 缺失时改指主仓库同一相对路径（只读）；
  SHA 照常由 modules.load() 核对。
- LV：KF 49 行业里过去 36 个月月收益波动最低的 10 个行业等权（L-026 P2 / modules._tilt 的入选写法，倾斜比例 100%）。
- 湍流（Kritzman & Li 2010）：11 个 KF 板块（KF 12 行业去掉 Other）月收益相对过去 120 个月均值、协方差的
  马氏距离平方 / 11；信号月 m「湍流」= d(m) ≥ 截至 m 的全部 d 的 80% 分位（扩张窗口，至少 120 个 d）。
- NDQ（探索 X1）：纳斯达克综合价格指数月末收盘环比 + 1%/年股息近似。

只在内存里构造序列，不把任何月度收益写盘（AQR 条款）。
"""
from __future__ import annotations

import hashlib
import json
import math
import sys
from pathlib import Path

import numpy as np

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
MAIN = Path("/Users/hassan/AndroidStudioProjects/WebWS/BusinessWeb")
sys.path.insert(0, str(ROOT / "docs/research/strategy-optimize-2026-11-30"))
import modules as M  # noqa: E402

RAW = HERE / "inputs" / "raw"
N_LV, LV_LOOK = 10, 36
TURB_WIN, TURB_Q, TURB_MIN = 120, 0.80, 120


def _sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def load_modules():
    for k, p in list(M.P.items()):
        if not p.exists():
            alt = MAIN / p.relative_to(M.ROOT)
            if not alt.exists():
                M.stop(f"缺输入 {p}")
            M.P[k] = alt
    return M.load()


# ---------------------------------------------------------------- LV 股票部分
class Industry:
    def __init__(self):
        ind = json.loads(M.P["industry"].read_text())
        self.names = ind["industries"]
        self.ms = [d for d, _ in ind["returns"]]
        self.R = {d: [None if v is None else v / 100 for v in r] for d, r in ind["returns"]}

    def eligible_and_vol(self, t):
        """收益月 t 的候选（用 t−1 … t−36 的月收益；36 个月全有数据的行业）与各自波动。"""
        hist = [self.R.get(M.add_month(t, -1 - k)) for k in range(LV_LOOK)]
        if any(h is None for h in hist):
            return None, None
        cand = [i for i in range(len(self.names)) if all(h[i] is not None for h in hist)]
        vol = {}
        for i in cand:
            xs = [h[i] for h in hist]
            m = sum(xs) / len(xs)
            vol[i] = math.sqrt(sum((x - m) ** 2 for x in xs) / (len(xs) - 1))
        return cand, vol

    def members(self, t, n=N_LV):
        cand, vol = self.eligible_and_vol(t)
        if cand is None:
            return None
        cand = sorted(cand, key=lambda i: (vol[i], i))
        return cand[:n]


def build_lv(IND, ms, lag=1, cost=0.001, fee=0.0015 / 12, n=N_LV, chooser=None):
    """等权持有入选行业；收益月 t 用「收益月 t−lag+1 的入选」（lag=1：入选只用 t−1 及以前的数据）。

    chooser(t) 可替换入选函数（安慰剂）。行业内成本 = cost × 换手（目标对上月漂移后权重），费率每月 fee。
    入选行业当月收益缺失时剔除后等权（与 modules._tilt 相同）。
    """
    out, drift = {}, None
    for t in ms:
        s = M.add_month(t, -(lag - 1))
        mem = chooser(s) if chooser else IND.members(s, n)
        if not mem:
            M.stop(f"LV 缺 {t}")
        r = IND.R[t]
        mem = [i for i in mem if r[i] is not None]
        target = {i: 1 / len(mem) for i in mem}
        to = 0.0
        if drift is not None:
            for i in set(target) | set(drift):
                to += abs(target.get(i, 0) - drift.get(i, 0))
        gross = sum(w * r[i] for i, w in target.items())
        out[t] = (1 + gross - fee) * (1 - cost * to) - 1
        V = 1 + gross
        drift = {i: w * (1 + r[i]) / V for i, w in target.items()}
    return out


# ---------------------------------------------------------------- 湍流
def turbulence(series_by_month, months_all, win=TURB_WIN):
    """series_by_month[m] = 收益向量（list）。返回 {m: d(m)}，d 用 m 之前 win 个月的均值与协方差（样本协方差）。"""
    X = np.array([series_by_month[m] for m in months_all], dtype=float)
    n = X.shape[1]
    out = {}
    for j in range(win, len(months_all)):
        H = X[j - win:j]
        mu = H.mean(axis=0)
        S = np.cov(H, rowvar=False, ddof=1)
        e = X[j] - mu
        out[months_all[j]] = float(e @ np.linalg.solve(S, e) / n)
    return out


def turb_flags(d, q=TURB_Q, min_n=TURB_MIN):
    """信号月 m：d(m) ≥ {d(s): s ≤ m} 的 q 分位（numpy 默认线性插值），至少 min_n 个 d。"""
    ms = sorted(d)
    vals, out = [], {}
    for m in ms:
        vals.append(d[m])
        if len(vals) >= min_n:
            out[m] = bool(d[m] >= float(np.quantile(np.array(vals), q)))
    return out


def sector_turbulence(D):
    kms, K, _, _ = D.extra["kf12"]
    rows = {m: list(K[j]) for j, m in enumerate(kms)}
    return turbulence(rows, kms)


def asset_turbulence(D, start="1975-02"):
    ms = M.months(start, M.END)
    rows = {m: [D.MKT[m], D.sleeves["BOND"][m], D.sleeves["GOLD"][m]] for m in ms}
    return turbulence(rows, ms)


# ---------------------------------------------------------------- 纳斯达克（探索）
def ndq_monthly():
    man = json.loads((HERE / "inputs" / "MANIFEST.json").read_text())
    p = HERE / "inputs" / "ixic_month_end.json"
    if _sha(p) != man["ixic_month_end.json"]:
        M.stop("ixic_month_end.json SHA 不符")
    rows = json.loads(p.read_text())["rows"]
    last = {d[:7]: c for d, c in rows}
    ms = sorted(last)
    return {b: last[b] / last[a] - 1 + 0.01 / 12 for a, b in zip(ms, ms[1:])}


# ---------------------------------------------------------------- ETF（描述）
def etf_monthly(sym):
    import datetime as dt
    man = json.loads((HERE / "inputs" / "MANIFEST.json").read_text())
    p = RAW / f"{sym}_yahoo_chart.json"
    if _sha(p) != man[f"raw/{p.name}"]:
        M.stop(f"{p.name} SHA 不符")
    r = json.loads(p.read_text())["chart"]["result"][0]
    off = r["meta"].get("gmtoffset", -18000)
    ts, adj = r["timestamp"], r["indicators"]["adjclose"][0]["adjclose"]
    last = {}
    for t, a in zip(ts, adj):
        if a is None:
            continue
        d = dt.datetime.fromtimestamp(t + off, dt.timezone.utc).strftime("%Y-%m-%d")
        last[d[:7]] = (d, a)
    ms = sorted(last)
    return {b: last[b][1] / last[a][1] - 1 for a, b in zip(ms, ms[1:])}, ms[0]


if __name__ == "__main__":
    D = load_modules()
    print(json.dumps({"reconcile_maxDiff": D.extra["reconcile"]["maxDiff"], "tiers_last": max(D.TIER)}))
