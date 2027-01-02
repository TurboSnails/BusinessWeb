"""L-044 草稿 D4。只用已完成的 R9 探索区校准四项检验，只输出两套实现一致的汇总。"""

from __future__ import annotations

import argparse
import hashlib
import json
import sys

import numpy as np
import pandas as pd
from scipy.special import ndtr

from factorlab import guard, store
from scripts import l044_preflight as prep
from scripts.l044_power_reference import reference_counts

FOLDER = prep.ROUNDS.parents[1] / "factorlab-us-2027Q1"
PINS = {
    "DRAFT-L044-us.md": "314f595601e229db1e5d02a89d6b018b78778bfa73cefac49f46c848cec4d850",
    "D4-METHOD.md": "922497029fbc68b17ed1f53aab75685131bccdc1bf2840ff6b3efd8c165e4712",
}
MONTHS = (35, 36, 37)
DATES = pd.date_range("1963-07-31", "2023-10-31", freq="ME")
SOURCES = {
    "Portfolios_Formed_on_NI": {"< 0": "NI"},
    "Portfolios_Formed_on_RESVAR": {"Lo 20": "RESVAR"},
    "Portfolios_Formed_on_E-P": {"Hi 20": "EP"},
    "Portfolios_Formed_on_AC": {"Lo 20": "AC"},
    "F-F_Research_Data_Factors": {"Mkt-RF": "Mkt-RF", "RF": "RF"},
}
LEGS = ("NI", "RESVAR", "EP", "AC")


def _check_inputs() -> dict:
    for name, digest in PINS.items():
        if hashlib.sha256((FOLDER / name).read_bytes()).hexdigest() != digest:
            raise ValueError(f"{name} 有变化，请先核对校准约定")
    if (store.root().resolve() != (prep.ROOT / "factor-data").resolve()
            or store.lockbox_start("us_kf") != pd.Timestamp("2023-11-01")):
        raise ValueError("读取路径或锁箱起点与已核对的输入不一致")
    return prep.check_local()


def _read_panel() -> pd.DataFrame:
    """每列与完整月历单独核对。即使五张表缺少同一个月，也不能把缺口接起来。"""
    panel = pd.DataFrame(index=DATES)
    for source, ports in SOURCES.items():
        raw = store.read_kf(source, start=DATES[0], end=DATES[-1])
        if (raw["dataset"].isna().any() or not raw["dataset"].eq(source).all()
                or not raw["date"].isin(DATES).all()):
            raise ValueError(f"{source} 返回了范围外的月份或其他数据集")
        vw = raw.loc[raw["weighting"].eq("vw")].set_index("date")
        for port, name in ports.items():
            series = vw.loc[vw["portfolio"].eq(port), "ret"].sort_index()
            if not series.index.equals(DATES) or not np.isfinite(series.to_numpy(float, na_value=np.nan)).all():
                raise ValueError(f"{source} {port} 月历不符或观测无效")
            panel[name] = series.astype(float)
    return panel


def _estimate(market: np.ndarray, excess: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """每列共用市场与常数项。只求截距的 HAC 方差，权重为 OLS 左逆第一行。"""
    n = len(market)
    design = np.column_stack((np.ones(n), market))
    if np.linalg.matrix_rank(design) != 2:
        raise ValueError("市场回归矩阵不满秩")
    weights = np.linalg.pinv(design)
    coefficients = weights @ excess
    score = weights[0, :, None] * (excess - design @ coefficients)
    variance = np.sum(score**2, axis=0)
    lags = int(4 * (n / 100) ** (2 / 9))
    for lag in range(1, lags + 1):
        variance += 2 * (1 - lag / (lags + 1)) * (score[lag:] * score[:-lag]).sum(axis=0)
    if not np.isfinite(coefficients).all() or not np.isfinite(variance).all() or (variance <= 0).any():
        raise ValueError("回归估计或 HAC 标准误无效")
    return 12 * coefficients[0], 12 * np.sqrt(variance)


def _check_r9(panel: pd.DataFrame, combo: dict, eligible: list[dict]) -> None:
    """复核原 R9 已发表的十组统计量，避免把错误的组合、单位或基准带入校准。"""
    series = panel[list(LEGS)].copy()
    series["U1"] = series.mean(axis=1, skipna=False)
    rows = [("U1", combo, 2000, "post2000")]
    for c in eligible:
        name = SOURCES[c["dataset"]][c["ports"][0]]
        rows.append((name, c, c["pub"] + 1, "post"))
    for name, original, start, key in rows:
        for period, year in (("full", 1963), (key, start)):
            use = panel.index.year >= year
            sample = original[period]
            y = (series.loc[use, name] - panel.loc[use, "RF"]).to_numpy()[:, None]
            a, se = _estimate(panel.loc[use, "Mkt-RF"].to_numpy(), y)
            if (len(y) != sample["n"] or abs(a[0] - sample["alpha_ann"]) > 1e-9
                    or abs(a[0] / se[0] - sample["alpha_t"]) > 1e-9):
                raise ValueError(f"{name} {period} 与 R9 汇总不符")


def _counts(estimates: np.ndarray, errors: np.ndarray, effects: np.ndarray) -> dict:
    # 即使没达到幅度也进四项校正。草稿要求严格小于，不能直接用 guard.holm 返回的 <= 标记。
    magnitude = estimates >= effects / 2
    pvals = ndtr(-estimates / errors)
    passed = np.stack([guard.holm(p)[0] < 0.05 for p in pvals])
    both = magnitude & passed
    return {"magnitude": magnitude.sum(axis=0).tolist(), "holm": passed.sum(axis=0).tolist(),
            "both": both.sum(axis=0).tolist(), "any_holm": int(passed.any(axis=1).sum()),
            "any_both": int(both.any(axis=1).sum()), "all_both": int(both.all(axis=1).sum())}


def rolling_counts(panel: pd.DataFrame, effects: np.ndarray, months: int) -> dict:
    if (months not in MONTHS or len(panel) < months or not panel.index.equals(DATES[:len(panel)])
            or list(panel) != [*LEGS, "Mkt-RF", "RF"] or not np.isfinite(panel.to_numpy()).all()
            or effects.shape != (4,) or not np.isfinite(effects).all() or (effects <= 0).any()):
        raise ValueError("缺少完整的探索期月历、四个效应假设或有效窗口")
    market = panel["Mkt-RF"].to_numpy()
    legs = panel[list(LEGS)].to_numpy() - panel[["RF"]].to_numpy()
    # U1 的标准误由同窗等权组合的残差得到，不平均各自的标准误。
    responses = np.column_stack((legs.mean(axis=1), legs[:, 1], legs[:, 2], legs[:, 0]))
    windows = [_estimate(market[i:i + months], responses[i:i + months]) for i in range(len(panel) - months + 1)]
    alpha, se = map(np.stack, zip(*windows))
    noise = alpha - alpha.mean(axis=0)
    return {"null": _counts(noise, se, effects), "effect": _counts(noise + effects, se, effects)}


def calibrate() -> dict:
    combo, eligible = prep.read_r9(prep.ROUNDS)
    inputs = _check_inputs()
    effects = np.array(prep.draft_effects(eligible))
    panel = _read_panel()
    if not panel.index.equals(DATES) or _check_inputs() != inputs:
        raise ValueError("读取期间样本或输入发生变化")
    _check_r9(panel, combo, eligible)
    results = {}
    for months in MONTHS:
        counts = rolling_counts(panel, effects, months)
        if counts != reference_counts(panel.copy(), effects.copy(), months):
            raise ValueError(f"{months} 个月的两套功效计算不一致，停止输出")
        results[str(months)] = {"windows": len(DATES) - months + 1, **counts}
    return {"stage": "draft", "unseal_authorized": False, "rolling_power_done": True,
            "method_sha256": PINS["D4-METHOD.md"], "parquet_sha256": prep.PARQUET,
            "calibration": {"from": "1963-07", "through": "2023-10", "months": len(DATES)},
            "candidates": list(prep.NAMES), "scenario": "D1-post_D2-a", "r9_matches": True,
            "independent_counts_match": True, "counts": results}


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="与仓库已保存的 D4 汇总逐项核对")
    args = parser.parse_args(argv)
    try:
        report = calibrate()
        if args.check:
            stored = json.loads((FOLDER / "D4-COUNTS.json").read_text(encoding="utf-8"))
            # JSON 布尔值不能用整数 0、1 替代。
            if json.dumps(report, sort_keys=True) != json.dumps(stored, sort_keys=True):
                raise ValueError("D4 汇总与本次重算不一致")
    except (OSError, KeyError, ValueError, TypeError, IndexError, np.linalg.LinAlgError) as error:
        print(f"L-044 功效校准停止。{error}", file=sys.stderr)
        return 3
    print(json.dumps(report, indent=2, allow_nan=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
