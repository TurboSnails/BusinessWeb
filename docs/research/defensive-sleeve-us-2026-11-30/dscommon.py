#!/usr/bin/env python3
"""L-085 共用：在 L-077 统一月末口径（`strategy-optimize-2026-11-30/modules.py`）之上加「非股票部分」要用的
可持有序列（扣费后的债券、黄金、TIPS）与两个状态变量（股债相关性、通胀）。

- 状态变量在**信号月 m** 读数，收益月 t 用 m = t − 1（晚一个月检验用 t − 2）。
  - 股债相关性 RHO(m)：大盘（KF Mkt−RF + RF）与 5 年期合成国债月收益在 m−35 … m 共 36 个月的皮尔逊相关。
  - 通胀 PI(m)：CPI(m−1) / CPI(m−13) − 1（FRED CPIAUCSL；m−1 月的 CPI 在 m 月中旬公布，m 月末已知）。
- 扣费（只用于本研究新持有的套，B / E1 / R2 照原研究口径不变）：债券 0.15%/年（IEI 费率量级）、
  黄金 0.40%/年（GLD 费率）、TIPS 用 ETF 复权价已含费、管理期货沿用 L-055 的 1.5%/年。
- AQR 原始文件在 worktree 里不存在时改读主仓库的同一文件（SHA 由 modules.load() 核对）。

只在内存里构造序列，不把任何月度序列写盘（AQR 条款）。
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
sys.path.insert(0, str(R / "strategy-optimize-2026-11-30"))
import modules as M  # noqa: E402

MAIN_REPO = Path("/Users/hassan/AndroidStudioProjects/WebWS/BusinessWeb")
if not M.P["aqr"].exists():
    M.P["aqr"] = MAIN_REPO / "data-raw/managed-futures/raw/aqr-Time-Series-Momentum-Factors-Monthly.xlsx"

P3 = {"cpi": ROOT / "research-py/data/processed/cpi_monthly.csv", "tip": HERE / "inputs/tip_monthly.json"}
SHA3 = {"cpi": "99ffba52afc04083193ea8840c3fa2059534310e33830ed6c40d0bf0fdfde9f4",
        "tip": "ad73a5371bec67310796b90d28575e6a65d31a9ea6f6e84b79c75c551a7ac5b3"}
FEE = {"BOND": 0.0015, "GOLD": 0.0040, "MF": 0.015}
RHO_N = 36
PI_TH = 0.03


def _sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def corr(xs, ys):
    n = len(xs)
    mx, my = sum(xs) / n, sum(ys) / n
    sxy = sum((a - mx) * (b - my) for a, b in zip(xs, ys))
    sxx = sum((a - mx) ** 2 for a in xs)
    syy = sum((b - my) ** 2 for b in ys)
    return sxy / math.sqrt(sxx * syy)


def rho_series(D, n=RHO_N, start="1965-01", end=M.END):
    B = D.sleeves["BOND"]
    out = {}
    for m in M.months(start, end):
        win = [M.add_month(m, -k) for k in range(n - 1, -1, -1)]
        if any(x not in B or x not in D.MKT for x in win):
            continue
        out[m] = corr([D.MKT[x] for x in win], [B[x] for x in win])
    return out


def load_cpi():
    out = {}
    with open(P3["cpi"], newline="") as f:
        for rec in csv.DictReader(f):
            out[rec["month"]] = float(rec["cpi"])
    return out


def pi_series(cpi, start="1965-01", end="2026-11"):
    """k = 不晚于 m−1 且 k、k−12 都有数据的最近月份（2025-10 因美国政府停摆 BLS 未公布 CPI，此时退一个月）。"""
    out = {}
    for m in M.months(start, end):
        for back in range(1, 4):
            a, b = M.add_month(m, -back), M.add_month(m, -back - 12)
            if a in cpi and b in cpi:
                out[m] = cpi[a] / cpi[b] - 1
                break
    return out


def load_tip():
    rows = json.loads(P3["tip"].read_text())["rows"]
    px = {m: v for m, v, _ in rows}
    ms = sorted(px)
    return {b: px[b] / px[a] - 1 for a, b in zip(ms, ms[1:])}


def with_fees(D, mult=1.0):
    """返回扣费后的可持有套字典（mult=2 为费率翻倍；管理期货按 L-055 公式重建 fee=1.5%×mult）。"""
    S = dict(D.sleeves)
    S["BONDF"] = {m: r - mult * FEE["BOND"] / 12 for m, r in D.sleeves["BOND"].items()}
    S["GOLDF"] = {m: r - mult * FEE["GOLD"] / 12 for m, r in D.sleeves["GOLD"].items()}
    if mult != 1.0:
        S["MF"] = M.build_mf(D.extra["tsmom"], D.RF, fee=FEE["MF"] * mult)
    return S


def load():
    for k, h in SHA3.items():
        got = _sha(P3[k])
        if got != h:
            M.stop(f"{P3[k]} SHA {got} ≠ {h}")
    D = M.load()
    cpi = load_cpi()
    X = {"RHO": rho_series(D), "PI": pi_series(cpi), "TIP": load_tip(), "CPI": cpi}
    for n in (24, 60):
        X[f"RHO{n}"] = rho_series(D, n)
    return D, X


def runs_of(flags, ms):
    """把 {月: bool} 在 ms 上分段，返回 [[起, 止, 长度, 值], ...]。"""
    out = []
    for t in ms:
        v = flags[t]
        if out and out[-1][3] == v:
            out[-1][1] = t
            out[-1][2] += 1
        else:
            out.append([t, t, 1, v])
    return out


if __name__ == "__main__":
    D, X = load()
    print(json.dumps({"rho_first": min(X["RHO"]), "pi_first": min(X["PI"]), "tip": [min(X["TIP"]), max(X["TIP"])]}))
