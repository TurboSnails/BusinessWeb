#!/usr/bin/env python3
"""L-078 共用：在 L-077 统一月末口径（`strategy-optimize-2026-11-30/modules.py`）之上加第二轮要用的信号。

- L-074 主信号 S = 恐慌 P ∧ 深跌 D ∧ 消退 F ∧ 趋势 T（逐字复制 `divergent-vol-2026-11-30/run.py` 第 74–139 行的
  信号函数，读同一份冻结输入 `gsr-vix-bottom-2026-11-29/inputs.json`），载入时与 L-074 `results.json` 公布的
  49 个信号月逐月核对，不符即停。
- 月末趋势 T(m)：m 月最后收盘 ≥ 含当月最近 10 个月末收盘的均值（L-074 定义，回补「续持」条件用它）。
- v2.2 未经趋势修正的宏观档 `regime`（L-071 `tiers.json`，生产代码重算；`base` 须与 L-077 用的 pageFinal 逐月相同）。
- L-072 信号表（`divergent-late-cycle-2026-11-30/signals.json`）：月均价趋势 trendUp 与 L-023 裂缝数 n。

只构造信号与权重，不把任何月度收益写盘（AQR 条款）。
"""
from __future__ import annotations

import hashlib
import json
import math
import sys
from collections import defaultdict
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
R = ROOT / "docs/research"
sys.path.insert(0, str(R / "strategy-optimize-2026-11-30"))
import modules as M  # noqa: E402

P2 = {
    "gsr": R / "gsr-vix-bottom-2026-11-29/inputs.json",
    "l074": R / "divergent-vol-2026-11-30/results.json",
    "l071": R / "divergent-trend-2026-11-30/tiers.json",
    "l072": R / "divergent-late-cycle-2026-11-30/signals.json",
}
SHA2 = {
    "gsr": "a674428f9b8d7764363ab5533cb02967300c37411b7c38fee0f07b89f801e215",
    "l074": "c837424f9fc10496c4d5c9443945fdafcf9d459457416a01bd7e87b7ae6bcb70",
    "l071": "86a20f38597dba77306ff2452e2037f9ad054f1fce33a78eebfc17cbe360c614",
    "l072": "358814a4cd11a29607a4b8a259aa96b5ea96e25a59875e9725f6c416112bd994",
}
SIG0, SIG1 = "1972-01", "2026-10"  # 计算信号的月份范围（L-074 主窗口 1973-03 起，这里往前补到 1972-01 供 1973-02 起的长窗口用）
TIERS = ["offense", "lean-offense", "neutral", "lean-defense", "defense"]


def _sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


class Signals:
    """L-074 信号（逐字复制其函数），外加月末趋势。"""

    def __init__(self, G):
        spx = G["daily"]["spx"]
        self.dates = [d for d, _ in spx]
        closes = [c for _, c in spx]
        logs = [0.0] + [math.log(closes[j] / closes[j - 1]) for j in range(1, len(spx))]

        def realized(i, n):
            w = logs[i - n + 1:i + 1]
            mu = sum(w) / n
            return math.sqrt(sum((x - mu) ** 2 for x in w) / (n - 1)) * math.sqrt(252) * 100

        sig20 = [None] * len(spx)
        for i in range(20, len(spx)):
            sig20[i] = realized(i, 20)
        by_m = defaultdict(list)
        for i, d in enumerate(self.dates):
            by_m[d[:7]].append(i)
        months_all = sorted(by_m)
        rv = {m: sum(sig20[i] for i in by_m[m] if sig20[i] is not None) / max(1, sum(1 for i in by_m[m] if sig20[i] is not None))
              for m in months_all if any(sig20[i] is not None for i in by_m[m])}
        rv_months = sorted(rv)
        pRV = {}
        for k, m in enumerate(rv_months):
            w = [rv[x] for x in rv_months[max(0, k - 119):k + 1]]
            if len(w) >= 60:
                pRV[m] = sum(v <= rv[m] for v in w) / len(w)
        dd_day = [closes[i] / max(closes[max(0, i - 251):i + 1]) - 1 for i in range(len(spx))]
        self.dd_min_m = {m: min(dd_day[i] for i in by_m[m]) for m in months_all}
        self.mclose = {m: closes[by_m[m][-1]] for m in months_all}
        self.sig20, self.by_m, self.months_all, self.pRV = sig20, by_m, months_all, pRV

    def panic(self, m, th=0.90):
        return any(self.pRV.get(M.add_month(m, -k), 0) >= th for k in range(6))

    def deep(self, m, th=-0.15):
        return any(self.dd_min_m.get(M.add_month(m, -k), 0) <= th for k in range(6))

    def fade(self, m, X=0.40):
        pk = max(self.sig20[i] for k in range(6) for i in self.by_m.get(M.add_month(m, -k), []) if self.sig20[i] is not None)
        return self.sig20[self.by_m[m][-1]] <= (1 - X) * pk

    def trend(self, m):
        i = self.months_all.index(m)
        return self.mclose[m] >= sum(self.mclose[x] for x in self.months_all[i - 9:i + 1]) / 10


def load():
    """返回 (D, X)：D 为 L-077 的数据容器；X 为第二轮信号字典。"""
    for k, h in SHA2.items():
        got = _sha(P2[k])
        if got != h:
            M.stop(f"{P2[k]} SHA {got} ≠ {h}")
    D = M.load()
    G = json.loads(P2["gsr"].read_text())
    sg = Signals(G)
    ms = M.months(SIG0, SIG1)
    P = {m: sg.panic(m) for m in ms}
    Dp = {m: sg.deep(m) for m in ms}
    F = {m: sg.fade(m) for m in ms}
    T = {m: sg.trend(m) for m in ms}
    S = [m for m in ms if P[m] and Dp[m] and F[m] and T[m]]
    PDF = [m for m in ms if P[m] and Dp[m] and F[m]]
    ref = json.loads(P2["l074"].read_text())["signal"]["months"]
    mine = [m for m in S if "1973-03" <= m <= "2026-10"]
    if mine != ref:
        M.stop(f"S 与 L-074 公布的信号月不符：{sorted(set(mine) ^ set(ref))}")
    extra_pre = [m for m in S if m < "1973-03"]

    # L-060 J（金银比双高）+ 消退 + 趋势：L-074 X5 的信号（m−5 … m 中出现过 J，且 F ∧ T）
    J = D.signals["J"]
    X5 = [m for m in ms if any(M.add_month(m, -k) in J for k in range(6)) and F[m] and T[m]]
    ref_x5 = json.loads(P2["l074"].read_text())["explore"]["X5"].get("signalMonths")

    t71 = json.loads(P2["l071"].read_text())
    order = t71["tierOrder"]
    base = {m: order[int(c)] for m, c in zip(t71["months"], t71["base"])}
    regime = {m: order[int(c)] for m, c in zip(t71["months"], t71["regime"])}
    bad = [m for m in base if m in D.TIER and base[m] != D.TIER[m]]
    if bad:
        M.stop(f"L-071 base 档位与 pageFinal 不符：{bad[:5]}")

    rows = json.loads(P2["l072"].read_text())["rows"]
    trend_up = {r["d"]: r["trendUp"] for r in rows}
    cracks = {r["d"]: r["n"] for r in rows}

    X = {"P": P, "D": Dp, "F": F, "T": T, "S": S, "PDF": PDF, "X5": X5, "X5_ref": ref_x5, "S_pre1973": extra_pre,
         "base": base, "regime": regime, "trendUp": trend_up, "cracks": cracks}
    return D, X


def window_set(sig_months, lo, hi):
    """信号月 s 之后第 lo … hi 个收益月（含两端）的并集。"""
    return {M.add_month(s, k) for s in sig_months for k in range(lo, hi + 1)}


def runs(months_in, ms):
    out = []
    for t in ms:
        if t in months_in:
            if out and out[-1][-1] == M.add_month(t, -1):
                out[-1].append(t)
            else:
                out.append([t])
    return out


if __name__ == "__main__":
    D, X = load()
    print(json.dumps({"S": len(X["S"]), "S_pre1973": X["S_pre1973"], "PDF": len(X["PDF"]), "X5": X["X5"], "X5_ref": X["X5_ref"]}, ensure_ascii=False))
