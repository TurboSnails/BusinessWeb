"""L-044 D11 小样本压力测试。只生成合成数据，不读取行情、账本或锁箱。"""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
from functools import lru_cache
from pathlib import Path

import numpy as np
from scipy.signal import lfilter
from scipy.special import betainccinv, ndtr, stdtr

from scripts.l044_size import MONTHS, statistics

FOLDER = Path(__file__).resolve().parents[2] / "docs/research/factorlab-us-2027Q1"
PLAN = "87ff515cd52827354bbd3d82ec69d5081f1b21134b4bd18fac50da01dbd944de"
FIT = "67ae88e50448818f3b481695a11ab5ed7211e7b729a566ff9561b43aa0854bae"
SCENARIOS = {
    # ρ、厚尾创新、共同波动状态
    "iid": (0.0, False, False),
    "ar_pos": (0.30, False, False),
    "ar_neg": (-0.30, False, False),
    "volatility": (0.0, False, True),
    "heavy_ar": (0.30, True, True),
    "outside": (0.55, True, True),
}
TRAIN = ("iid", "ar_pos", "ar_neg", "volatility", "heavy_ar")
METHODS = ("hac_normal", "hac_t", "envelope")
MASKS = tuple(f"{i:04b}" for i in range(15))
STRONG = np.array([2.0, 4.0, 4.0, 4.0]) / np.sqrt(35)
SIGNAL = np.full(4, 0.75 / np.sqrt(35))
SEED = 4411
TRIALS = 50_000
DELTA = 0.01 / (len(TRAIN) * len(MONTHS) * 4 * 4)
CELLS = (len(METHODS) * len(SCENARIOS) + 1) * len(MONTHS) * len(MASKS)
TAIL = 0.05 / (2 * CELLS)


def samples(name: str, *, validation: bool, trials: int, batch: int):
    """不同用途、情景和变量分开播种。改变分块不应改变任何轨迹。"""
    if (name not in SCENARIOS or type(validation) is not bool or (not validation and name not in TRAIN)
            or trials <= 0 or batch <= 0):
        raise ValueError("情景、样本用途或模拟次数错误")
    rho, heavy, switching = SCENARIOS[name]
    market, noise, state = (
        np.random.Generator(np.random.PCG64([SEED, int(validation), tuple(SCENARIOS).index(name), stream]))
        for stream in range(3)
    )
    for start in range(0, trials, batch):
        b = min(batch, trials - start)
        shape = (b, 137, 4)
        eps = noise.standard_t(5, size=shape) * np.sqrt(3 / 5) if heavy else noise.standard_normal(shape)
        if rho:
            eps[:, 1:] *= np.sqrt(1 - rho**2)
            eps = lfilter([1.0], [1.0, -rho], eps, axis=1)
        if switching:
            u = state.random(shape[:2])
            switches = u < 0.10
            switches[:, 0] = u[:, 0] < 0.50
            high = switches.cumsum(axis=1) % 2 == 1
            eps *= np.where(high, np.sqrt(1.75), 0.5)[:, :, None]
        yield np.concatenate((market.standard_normal((b, 37, 1)), eps[:, 100:]), axis=2)


def shift(draws: np.ndarray, mu: np.ndarray) -> np.ndarray:
    """在四个候选上指定均值变化，由组合恒等式解出 AC 的变化。"""
    if (draws.ndim != 3 or draws.shape[-1] != 5 or mu.shape != (4,)
            or not np.isfinite(mu).all() or not np.isfinite(draws).all()):
        raise ValueError("缺少完整模拟输入或四项效应")
    return draws + np.array([0.0, mu[3], mu[1], mu[2], 4 * mu[0] - mu[1:].sum()])


@lru_cache(maxsize=4)
def _tail_table(b: int, delta: float) -> np.ndarray:
    k = np.arange(b)
    upper = betainccinv(k + 1, b - k, delta)
    table = np.append(np.maximum(upper, (k + 1) / (b + 1)), 1.0)
    if not np.isfinite(table).all() or (np.diff(table) < 0).any():
        raise ValueError("尾概率计算异常")
    return table


def envelope_p(train: np.ndarray, obs: np.ndarray, delta: float) -> np.ndarray:
    """逐项取最保守的校准尾概率。包含相等观测，另为模拟计数误差留余量。"""
    if (train.ndim != 3 or train.shape[-1] != 4 or not train.size or obs.ndim != 2
            or obs.shape[-1] != 4 or not obs.size or not 0 < delta < 1
            or not np.isfinite(train).all() or not np.isfinite(obs).all()):
        raise ValueError("校准表、待检统计量或尾部错误率无效")
    b = train.shape[1]
    # 第 j 大值取各情景最大，等价于对每个阈值取各情景 >= 该值的最大计数。
    ordered = np.sort(train, axis=1).max(axis=0)
    k = np.column_stack([b - np.searchsorted(ordered[:, i], obs[:, i], side="left") for i in range(4)])
    return _tail_table(b, delta)[k]


def holm_reject(p: np.ndarray) -> np.ndarray:
    """四项都进入族。直接对调整后 p 做严格比较，保留原列顺序。"""
    if (p.ndim != 2 or p.shape[1] != 4 or not np.isfinite(p).all()
            or (p < 0).any() or (p > 1).any()):
        raise ValueError("必须提供完整四项有效 p 值")
    order = np.argsort(p, axis=1)
    adjusted = np.maximum.accumulate(np.take_along_axis(p, order, axis=1) * [4, 3, 2, 1], axis=1)
    rejected = np.empty_like(p, dtype=bool)
    np.put_along_axis(rejected, order, adjusted < 0.05, axis=1)
    return rejected


def count(p: np.ndarray) -> dict:
    """常数平移不改变残差。每个混合情景从同次抽样的零、强效应两组逐项取值。"""
    if p.ndim != 3 or p.shape[0] != 3 or p.shape[-1] != 4 or not p.size:
        raise ValueError("缺少零效应、强信号或功效对照")
    null, strong, signal = p
    errors = []
    for mask in MASKS:
        active = np.array([bit == "1" for bit in mask])
        rejected = holm_reject(np.where(active, strong, null))
        errors.append(int(rejected[:, ~active].any(axis=1).sum()))
    power = holm_reject(signal)
    return {"false_families": errors, "null_each": holm_reject(null).sum(axis=0).tolist(),
            "signal_each": power.sum(axis=0).tolist(), "signal_any": int(power.any(axis=1).sum()),
            "signal_all": int(power.all(axis=1).sum())}


def _fit(name: str, validation: bool, trials: int, batch: int) -> np.ndarray:
    # 训练只需要全零组。验证时三组用相同的噪声和市场，各自独立计算回归。
    groups = []
    for raw in samples(name, validation=validation, trials=trials, batch=batch):
        scenarios = (raw, shift(raw, STRONG), shift(raw, SIGNAL)) if validation else (raw,)
        groups.append(np.array([[statistics(draw[:, :n]) for draw in scenarios] for n in MONTHS]))
    # [窗长, 效应, HAC/OLS, 次数, 候选]
    result = np.concatenate(groups, axis=3)
    if result.shape != (3, 3 if validation else 1, 2, trials, 4) or not np.isfinite(result).all():
        raise ValueError("统计量不完整")
    return result


def evaluate(trials: int = TRIALS, batch: int = 1000) -> dict:
    train = np.stack([_fit(name, False, trials, batch)[:, 0, 0] for name in TRAIN])
    rows = {}
    for name in SCENARIOS:
        rows[name] = {}
        validation = _fit(name, True, trials, batch)
        for i, n in enumerate(MONTHS):
            hac, ols = validation[i, :, 0], validation[i, :, 1]
            calibrated = envelope_p(train[:, i], hac.reshape(-1, 4), DELTA).reshape(hac.shape)
            cell = {"hac_normal": count(ndtr(-hac)), "hac_t": count(stdtr(n - 2, -hac)),
                    "envelope": count(calibrated)}
            if name == "iid":
                cell["ols_t"] = count(stdtr(n - 2, -ols))
            rows[name][str(n)] = cell
    return rows


def _check_counts(row: dict, trials: int) -> None:
    """逐项与整批计数必须相容。失败时中止发布整份报告。"""
    errors, null, signal = row["false_families"], row["null_each"], row["signal_each"]
    any_signal, all_signal = row["signal_any"], row["signal_all"]
    if (len(errors) != len(MASKS) or len(null) != 4 or len(signal) != 4
            or any(type(k) is not int or not 0 <= k <= trials
                   for k in (*errors, *null, *signal, any_signal, all_signal))
            or not max(null) <= errors[0] <= sum(null)
            or not max(signal) <= any_signal <= sum(signal)
            or not sum(signal) - 3 * any_signal <= all_signal <= min(signal)):
        raise ValueError("误报或功效计数不完整或不一致")


def worst_cases(rows: dict, trials: int) -> dict:
    """每格分母相同，区间端点随计数单调。用最大计数同时检查所有格的上下界。"""
    summary = {}
    total = 0
    for scope, names in (("inside", TRAIN), ("outside", ("outside",))):
        summary[scope] = {}
        for method in (*METHODS, "ols_t") if scope == "inside" else METHODS:
            cells = []
            for name in names:
                if method == "ols_t" and name != "iid":
                    continue
                for n in MONTHS:
                    row = rows[name][str(n)][method]
                    _check_counts(row, trials)
                    for mask, k in zip(MASKS, row["false_families"], strict=True):
                        cells.append((k, name, n, mask))
            total += len(cells)
            k, name, n, mask = max(cells, key=lambda c: c[0])
            low = 1 - betainccinv(trials - k + 1, k, TAIL) if k else 0.0
            high = betainccinv(k + 1, trials - k, TAIL) if k < trials else 1.0
            summary[scope][method] = {
                "scenario": name, "months": n, "mask": mask, "count": k,
                "low": round(float(low), 8), "high": round(float(high), 8),
                "status": "above" if low > 0.05 else "within" if high <= 0.05 else "inconclusive",
            }
    if total != CELLS:
        raise ValueError("同时校验格数不符")
    return summary


def report() -> dict:
    for path, digest in ((FOLDER / "D11-STRESS-PLAN.md", PLAN), (Path(__file__).with_name("l044_size.py"), FIT)):
        if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
            raise ValueError(f"{path.name} 与模拟约定不同")
    rows = evaluate()
    return {"stage": "simulation_only", "unseal_authorized": False, "plan_sha256": PLAN, "seed": SEED,
            "training_trials": TRIALS, "validation_trials": TRIALS, "trained_on": list(TRAIN),
            "candidates": ["COMBO4", "RESVAR", "EP", "NI"], "masks": list(MASKS), "cells": CELLS,
            "worst": worst_cases(rows, TRIALS), "counts": rows}


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="全量重算，逐格核对保存的模拟汇总")
    args = parser.parse_args(argv)
    try:
        result = report()
        if args.check:
            saved = json.loads((FOLDER / "D11-STRESS.json").read_text(encoding="utf-8"))
            if json.dumps(result, sort_keys=True) != json.dumps(saved, sort_keys=True):
                raise ValueError("重算与已保存汇总不符")
        print(json.dumps(result, indent=2, allow_nan=False))
    except (ValueError, OSError, KeyError, TypeError) as e:
        print(f"D11 压力测试停止。{e}", file=sys.stderr)
        return 3
    return 0


if __name__ == "__main__":
    sys.exit(main())
