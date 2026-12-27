"""Two simultaneous one-sided tests using monthly clusters and calendar blocks."""

import numpy as np
from data333 import PERIODS

DAYS = PERIODS["main"]

MONTHS = len(DAYS.to_period("M").unique())


def blocks():
    shifts = np.random.default_rng(300).integers(
        MONTHS, size=(19999, (MONTHS + 6) // 7), dtype=np.int32
    )
    return ((shifts[:, :, None] + np.arange(7, dtype=np.int32)) % MONTHS).reshape(
        19999, -1
    )[:, :MONTHS]


def group(x, idx):
    mu = float(x.mean())
    months = (x.index.year - 2020) * 12 + x.index.month - 9
    score = np.bincount(months, weights=x - mu, minlength=MONTHS)
    n = np.bincount(months, minlength=MONTHS)
    count = n[idx].sum(axis=1)
    sim = score[idx].sum(axis=1) / np.where(count > 0, count, np.nan)
    return mu, score / len(x), sim


def stats(mu, u, sim):
    v = u @ u + 2 * sum((1 - i / 7) * (u[i:] @ u[:-i]) for i in range(1, 7))
    valid = sim[np.isfinite(sim)]
    return {
        "mean": mu,
        "t": float(mu / np.sqrt(v)),
        "p": float((1 + sum(valid >= mu)) / (len(valid) + 1)),
        "replicates": len(valid),
        "ci": (mu - np.quantile(valid, [0.975, 0.025])).tolist(),
    }


def infer(z, idx):
    a, u, x = group(z.loc[z.active, "net"], idx)
    b, v, y = group(z.loc[~z.active, "net"], idx)
    return stats(a, u, x), stats(a - b, u - v, x - y)
