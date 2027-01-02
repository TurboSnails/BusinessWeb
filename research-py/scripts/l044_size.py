"""L-044 D11 事后诊断。全零假设下只测 Holm 统计关，不读取任何市场文件。

固定 PCG64(4401) 的 50,000 组独立标准正态样本。每组 37 个月、市场和
四条独立噪声腿，三个长度共用前 T 个月。比较草稿的两种 HAC 参考分布，
并用满足同方差独立正态假设的常规 OLS t 作对照。不能据此选取确认规则。
"""

import json

import numpy as np
from scipy.stats import norm, t

MONTHS = (35, 36, 37)
SEED = 4401
TRIALS = 50_000


def statistics(draws: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """一次并行拟合多组含截距的回归，返回每组四个截距的 HAC t 和常规 t。"""
    if (draws.ndim != 3 or draws.shape[1] not in MONTHS
            or draws.shape[2] != 5 or not np.isfinite(draws).all()):
        raise ValueError("模拟输入应为完整的五列有限数")
    n = draws.shape[1]
    x = draws[:, :, 0]
    legs = draws[:, :, 1:]  # NI, RESVAR, EP, AC
    y = np.stack((legs.mean(axis=2), legs[:, :, 1], legs[:, :, 2], legs[:, :, 0]), axis=2)
    dx = x - x.mean(axis=1, keepdims=True)
    ss = (dx**2).sum(axis=1, keepdims=True)
    if (ss <= 0).any():
        raise ValueError("市场列无波动")
    w = 1 / n - x.mean(axis=1, keepdims=True) * dx / ss
    slope = (dx[:, :, None] * y).sum(axis=1) / ss
    residual = y - y.mean(axis=1, keepdims=True) - dx[:, :, None] * slope[:, None, :]
    alpha = (w[:, :, None] * y).sum(axis=1)
    score = w[:, :, None] * residual
    hac = (score**2).sum(axis=1)
    for lag in range(1, 4):
        hac += 2 * (1 - lag / 4) * (score[:, lag:] * score[:, :-lag]).sum(axis=1)
    ols = (residual**2).sum(axis=1) / (n - 2) * (w**2).sum(axis=1, keepdims=True)
    if any((v <= 0).any() or not np.isfinite(v).all() for v in (hac, ols)):
        raise ValueError("标准误无效")
    return alpha / np.sqrt(hac), alpha / np.sqrt(ols)


def simulate(trials: int = TRIALS, batch: int = 1000) -> dict:
    if trials <= 0 or batch <= 0:
        raise ValueError("模拟次数和批量须为正")
    rng = np.random.Generator(np.random.PCG64(SEED))
    # 只问 Holm 至少拒绝一项，即最小单侧 p 严格小于 0.05 / 4。
    z_cut = norm.isf(0.05 / 4)
    t_cut = {n: t.isf(0.05 / 4, n - 2) for n in MONTHS}
    counts = {str(n): dict(hac_normal=0, hac_t=0, ols_t=0) for n in MONTHS}
    for start in range(0, trials, batch):
        draws = rng.standard_normal((min(batch, trials - start), max(MONTHS), 5))
        for n in MONTHS:
            hac, ols = statistics(draws[:, :n])
            row = counts[str(n)]
            peak = hac.max(axis=1)
            row["hac_normal"] += int(np.count_nonzero(peak > z_cut))
            row["hac_t"] += int(np.count_nonzero(peak > t_cut[n]))
            row["ols_t"] += int(np.count_nonzero(ols.max(axis=1) > t_cut[n]))
    return {"seed": SEED, "trials": trials, "null_any_holm": counts}


if __name__ == "__main__":
    print(json.dumps(simulate(), indent=2))
