"""L-160 公用统计：HAC t、移动块重抽样、循环平移、账户路径。主检验的统计量在 run.py，本文件只提供参数、path_stats 与合成数据自检用的函数。
"""
from __future__ import annotations

import numpy as np

LAG, BLOCK, DRAWS, SEED = 20, 21, 9999, 20261223


def hac_t(d: np.ndarray, lag: int = LAG) -> float:
    """均值的 Bartlett HAC t。d 是全交易日序列（空仓日为 0）。"""
    u, n = d - d.mean(), len(d)
    v = u @ u + 2 * sum((1 - k / (lag + 1)) * (u[k:] @ u[:-k]) for k in range(1, lag + 1))
    return float(d.mean() / np.sqrt(max(v, 1e-30)) * n)


def block_p(d: np.ndarray, draws: int = DRAWS, block: int = BLOCK, lag: int = LAG) -> float:
    """圆形移动块、按均值为 0 中心化、学生化的单侧 p（均值 > 0）。"""
    rng, n = np.random.default_rng(SEED), len(d)
    c, t0 = d - d.mean(), hac_t(d, lag)
    k = n // block + 1
    hit = 0
    for _ in range(draws):
        i = ((rng.integers(0, n, k)[:, None] + np.arange(block)).ravel()[:n]) % n
        hit += hac_t(c[i], lag) >= t0
    return (1 + hit) / (draws + 1)


def shift_p(w: np.ndarray, r: np.ndarray, gap: int = 20) -> float:
    """循环平移：把仓位序列整体错开，看真实对齐是否比随便错开更好（不扣换仓费，两边相同）。"""
    n, x = len(w), float(w @ r)
    s = np.array([np.roll(w, k) @ r for k in range(gap, n - gap)])
    return float((1 + (s >= x).sum()) / (len(s) + 1))


def account(w: np.ndarray, r: np.ndarray, one_way: np.ndarray | float = 0.0) -> np.ndarray:
    """逐日净收益；起始与末日的进出场都计费。"""
    return w * r - np.abs(np.diff(w, prepend=0.0)) * one_way


def path_stats(x: np.ndarray, days: float = 244) -> dict:
    v = np.cumprod(1 + x)
    peak = np.maximum.accumulate(np.r_[1.0, v])[1:]
    return {"ann": float(v[-1] ** (days / len(x)) - 1), "mdd": float((v / peak - 1).min()), "vol": float(x.std() * np.sqrt(days)), "mean_day": float(x.mean())}
