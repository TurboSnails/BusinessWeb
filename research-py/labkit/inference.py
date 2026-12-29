"""检验的唯一入口。Newey–West 与 Holm 直接用 factorlab 的公开函数。"""

from __future__ import annotations

import numpy as np

from factorlab.guard import holm as _factorlab_holm


def _finite(x, what: str, min_len: int = 1) -> np.ndarray:
    a = np.asarray(x, dtype=float)
    if len(a) < min_len:
        raise ValueError(f"{what}长度 {len(a)}，至少要 {min_len}")
    ok = np.isfinite(a).reshape(len(a), -1).all(axis=1)
    if not ok.all():
        raise ValueError(f"{what}第 {int(np.argmin(ok)) + 1} 个是空值或无穷，先处理掉")
    return a


def _check_side(side: str) -> None:
    if side not in ("greater", "less"):
        raise ValueError(f"side 只能是 greater 或 less：{side!r}")


def newey_west_t(x, lag: int) -> float | None:
    """均值的 Newey–West t 值（Bartlett 核，不做小样本修正）；序列无波动时返回 None。"""
    # evaluate 连带加载 statsmodels 与整套数据层，用到时才导入
    from factorlab.evaluate import nw_tstat

    a = _finite(x, "序列", 3)
    if not 0 <= lag < len(a):
        raise ValueError(f"lag={lag} 须在 0 到 {len(a) - 1} 之间")
    if a.std() <= 1e-12:
        return None
    return nw_tstat(a, lag)


def block_bootstrap(x, stat, block: int, n: int, rng: np.random.Generator) -> np.ndarray:
    """循环块自助抽样：行为时间，随机起点取长 block 的连续段（首尾相接），拼到原长后算 stat，共 n 次。"""
    a = _finite(x, "序列")
    size = len(a)
    if not 1 <= block <= size:
        raise ValueError(f"block={block} 须在 1 到 {size} 之间")
    if n < 1:
        raise ValueError("抽样次数 n 须 ≥ 1")
    out = np.empty(n)
    for i in range(n):
        starts = rng.integers(0, size, size=-(-size // block))
        idx = (starts[:, None] + np.arange(block)).ravel()[:size] % size
        out[i] = stat(a[idx])
    if not np.isfinite(out).all():
        raise ValueError("统计量算出了空值或无穷")
    return out


def bootstrap_pvalue(boot, actual: float, *, null: float, side: str) -> float:
    """中心化自助单侧 p：(1 + #{boot − actual 不弱于 actual − null}) / (抽样次数 + 1)，不会为 0。"""
    _check_side(side)
    d = _finite(boot, "抽样结果") - actual
    gap = actual - null
    hits = d >= gap if side == "greater" else d <= gap
    return float((1 + hits.sum()) / (len(d) + 1))


def circular_shift_pvalue(actual: float, stats_by_shift, side: str) -> float:
    """循环平移 p。stats_by_shift 只含非零位移；零位移即实际值，分子分母各加 1 计入，p 不会为 0。

    greater：不低于实际值的位移占比；less：不高于。
    """
    _check_side(side)
    s = _finite(stats_by_shift, "位移统计量")
    hits = s >= actual if side == "greater" else s <= actual
    return float((1 + hits.sum()) / (len(s) + 1))


def holm(pvals) -> np.ndarray:
    """Holm 逐步校正后的 p，顺序与输入一致。"""
    p = _finite(pvals, "p 值")
    if ((p < 0) | (p > 1)).any():
        raise ValueError(f"p 值须在 0 到 1 之间：{p.tolist()}")
    return _factorlab_holm(p)[0]
