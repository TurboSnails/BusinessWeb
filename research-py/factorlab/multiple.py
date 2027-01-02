"""因子挖掘多重检验：有效试验数、紧缩夏普（DSR）、过拟合概率（PBO）、运气过 t≥2。

只读登记簿与月度收益序列，不碰行情。用法：

    cd research-py && uv run python -m factorlab.multiple [--market cn|hk|us|all]
"""

from __future__ import annotations

import argparse
import json
import math
from pathlib import Path

import numpy as np
import pandas as pd
from scipy import stats

from .evaluate import auto_lag, nw_tstat
from .guard import (MonthlyExploration, TrialLedger, deflated_sharpe, effective_trials,
                    monthly_exploration, pbo_cscv, trial_key)
from .report import _clean

ROOT = Path(__file__).resolve().parents[2]
REPORT_MD = ROOT / "docs/research/factorlab/MULTIPLE-TESTING.md"
REPORT_JSON = ROOT / "docs/research/factorlab/multiple-testing.json"

MARKETS = ("cn", "hk", "us")
MARKET_LABEL = {"cn": "A 股", "hk": "港股", "us": "美股"}

# 预注册三候选（docs/research/factorlab-confirm-2026Q4/PREREG.md）
CANDIDATES = [
    {
        "id": "K1",
        "label": "盈余惊喜",
        "factor": "cn_sue",
        "market": "cn",
        "column": "tmu_cap",
        "source_hash": "5e60044b630a",
        "params_hash": "2f0d6888b739",
        "config_hash": "efc06e526d76",
    },
    {
        "id": "K2",
        "label": "营收惊喜",
        "factor": "cn_sur",
        "market": "cn",
        "column": "tmu_cap",
        "source_hash": "e4013d23f458",
        "params_hash": "8f32cce74a31",
        "config_hash": "efc06e526d76",
    },
    {
        "id": "K3",
        "label": "换手波动",
        "factor": "turnover_vol_20d",
        "market": "cn",
        "column": "tmu_ew",
        "source_hash": "864ea3375908",
        "params_hash": "ba71e90221ca",
        "config_hash": "97643c4fdcb6",
    },
]

# 块自助：月度相关结构下的原假设（均值 = 0）
NULL_BLOCK = 6
NULL_SIMS = 2000
NULL_SEED = 20261127
T_THRESHOLD = 2.0
CORR_THRESHOLD = 0.7
PBO_BLOCKS = 16
DSR_THRESHOLD = 0.95  # 紧缩夏普常用门槛


def cluster_effective_trials(matrix: pd.DataFrame, threshold: float = CORR_THRESHOLD,
                             min_overlap: int = 24) -> dict:
    """按 |相关| 平均连接聚类的有效试验数（与 guard.effective_trials 同一算法，便于单测注入矩阵）。"""
    return effective_trials(matrix=matrix, threshold=threshold, min_overlap=min_overlap)


def explore_matrix(market: str, ledger: TrialLedger | None = None,
                   column: str = "tmu_cap") -> pd.DataFrame:
    """探索区、按写法去重后的月度收益矩阵（挑选发生在探索区）。"""
    return monthly_exploration(market, ledger).matrix(column)


def period_sharpe(x: pd.Series | np.ndarray) -> float:
    r = pd.Series(x).dropna()
    if len(r) < 3 or r.std(ddof=1) <= 0:
        return float("nan")
    return float(r.mean() / r.std(ddof=1))


def moments(x: pd.Series | np.ndarray) -> tuple[float, float, float, int]:
    r = pd.Series(x).dropna().to_numpy(float)
    T = len(r)
    if T < 3 or np.std(r, ddof=1) <= 0:
        return float("nan"), float("nan"), float("nan"), T
    return float(r.mean() / np.std(r, ddof=1)), float(stats.skew(r)), float(stats.kurtosis(r, fisher=False)), T


def count_t_ge2(matrix: pd.DataFrame, threshold: float = T_THRESHOLD) -> dict:
    """对每列算 Newey–West t，统计 t ≥ threshold 的个数。"""
    ts = {}
    for c in matrix.columns:
        t = nw_tstat(matrix[c])
        if np.isfinite(t):
            ts[str(c)] = float(t)
    n_pass = int(sum(1 for t in ts.values() if t >= threshold))
    return {"n_pass": n_pass, "n_tested": len(ts), "t_stats": ts}


def _bootstrap_tstats(x: np.ndarray) -> np.ndarray:
    """只用于同一完整时间窗的自助样本。截距模型的 Bartlett HAC，逐列对应 nw_tstat。"""
    periods = len(x)
    lag = auto_lag(periods)
    means = x.mean(axis=0)
    residuals = x - means
    # 截距估计量方差为加权残差交叉乘积之和除以 T²，与主计算保持相同的滞后和小样本口径。
    ss = np.einsum("ij,ij->j", residuals, residuals)
    for k in range(1, lag + 1):
        ss += 2 * (1 - k / (lag + 1)) * np.einsum("ij,ij->j", residuals[k:], residuals[:-k])
    valid = (ss > 0) & (np.ptp(x, axis=0) > 0)
    result = np.full(x.shape[1], np.nan)
    result[valid] = periods * means[valid] / np.sqrt(ss[valid])
    return result


def null_pass_distribution(matrix: pd.DataFrame, n_sims: int = NULL_SIMS, block: int = NULL_BLOCK,
                           threshold: float = T_THRESHOLD, seed: int = NULL_SEED) -> dict:
    """原假设：真实月均收益 = 0，保留截面相关与大致自相关。

    做法：先对完整重叠子样本去均值，再按块做循环块自助（同一时间索引作用于所有列），
    每次重算 NW t ≥ threshold 的个数。返回均值、分位数与 90% 区间。
    """
    if type(n_sims) is not int or n_sims < 1 or type(block) is not int or block < 1:
        raise ValueError("模拟次数和块长必须是正整数")
    m = matrix.dropna()
    x = m.to_numpy(float)
    T, N = x.shape
    if T < max(3, block * 2) or N < 1 or not np.isfinite(x).all():
        return {"n_sims": 0, "expected": float("nan"), "p05": float("nan"), "p50": float("nan"),
                "p95": float("nan"), "ci90": [float("nan"), float("nan")], "method": "block_bootstrap"}
    demeaned = x - x.mean(0)
    rng = np.random.default_rng(seed)
    counts = np.empty(n_sims, dtype=float)
    n_blocks = int(math.ceil(T / block))
    for i in range(n_sims):
        starts = rng.integers(0, T, size=n_blocks)
        idx = np.concatenate([np.arange(s, s + block) % T for s in starts])[:T]
        xb = demeaned[idx]
        t = _bootstrap_tstats(xb)
        # 靠近阈值时沿用原始实现，避免矩阵求和顺序改变临界判定。
        for j in np.flatnonzero(np.isclose(t, threshold, rtol=1e-10, atol=1e-12)):
            t[j] = nw_tstat(xb[:, j])
        counts[i] = np.count_nonzero(np.isfinite(t) & (t >= threshold))
    return {
        "n_sims": n_sims,
        "block": block,
        "seed": seed,
        "expected": float(counts.mean()),
        "p05": float(np.quantile(counts, 0.05)),
        "p50": float(np.quantile(counts, 0.50)),
        "p95": float(np.quantile(counts, 0.95)),
        "ci90": [float(np.quantile(counts, 0.05)), float(np.quantile(counts, 0.95))],
        "method": "block_bootstrap_demeaned",
    }


def candidate_dsr(cand: dict, n_effective: float | None, sr_var: float | None,
                  ledger: TrialLedger | None = None, *, sample: MonthlyExploration | None = None) -> dict:
    """按预注册四字段与指定列查找，不能由同名版本、别的权重或后续确认替代。"""
    sample = sample or monthly_exploration(cand["market"], ledger)
    key = trial_key(cand)
    rec, frame = sample.records.get(key), sample.frames.get(key)
    col = cand["column"]
    out = {**cand, "found": False, "T": 0, "sr_period": None, "dsr": None, "nw_t": None}
    if not rec or rec.get("market") != cand["market"]:
        return {**out, "issue": "未找到与预注册身份一致的月度探索记录"}
    if frame is None:
        return {**out, "issue": "探索序列缺失或核对失败"}
    if col not in frame:
        return {**out, "issue": f"缺少预注册列 {col}"}
    x = frame[col].dropna()
    if (not pd.api.types.is_numeric_dtype(x) or pd.api.types.is_bool_dtype(x)
            or not np.isfinite(x).all() or len(x) < 3 or x.nunique() < 2):
        return {**out, "issue": f"预注册列 {col} 没有足够的有效观测"}
    sr, skew, kurt, T = moments(x)
    if not np.isfinite([sr, skew, kurt]).all():
        return {**out, "issue": "候选统计量不可估计"}
    out.update({
        "found": True, "trial_id": rec["trial_id"], "series_path": rec["series_path"],
        "T": T, "mean": float(x.mean()), "sr_period": sr, "skew": skew, "kurtosis": kurt,
        "nw_t": nw_tstat(x, (rec.get("config") or {}).get("nw_lag")),
        "stats_tmu_cap_t_nw": (rec.get("stats") or {}).get("tmu_cap_t_nw"),
        "stats_tmu_ew_t_nw": (rec.get("stats") or {}).get("tmu_ew_t_nw"),
    })
    if (len(sample.frames) != len(sample.records) or n_effective is None
            or not np.isfinite(n_effective) or n_effective < 1):
        return {**out, "issue": "探索序列不完整，暂停计算紧缩夏普"}
    fallback = sr_var is None or not np.isfinite(sr_var) or sr_var <= 0
    v = 1 / (T - 1) if fallback else float(sr_var)
    return {**out, "n_effective_used": float(n_effective), "sr_var": v, "variance_fallback": fallback,
            "dsr": deflated_sharpe(sr, n_effective, v, T, skew, kurt)}


def analyze_market(market: str, ledger: TrialLedger | None = None, n_sims: int = NULL_SIMS,
                   *, sample: MonthlyExploration | None = None) -> dict:
    if type(n_sims) is not int or n_sims < 1:
        raise ValueError("自助模拟次数必须是正整数")
    sample = sample or monthly_exploration(market, ledger)
    n_monthly = len(sample.records)
    n_missing = n_monthly - len(sample.frames)
    mat = sample.matrix() if not n_missing else pd.DataFrame()
    eff = cluster_effective_trials(mat)["n_effective"] if not mat.empty else None
    srs = mat.mean() / mat.std(ddof=1)
    sr_var = float(srs.var(ddof=1)) if len(srs) > 2 else None
    common = mat.dropna()
    pbo = pbo_cscv(common, n_blocks=PBO_BLOCKS)
    # 实际和零假设必须使用同一组写法、完全相同的期末日期。无法比较时不把缺测作零。
    actual = count_t_ge2(common)
    comparable = bool(n_monthly and actual["n_tested"] == n_monthly and len(common) >= NULL_BLOCK * 2)
    null = null_pass_distribution(common, n_sims=n_sims) if comparable else {
        "n_sims": 0, "expected": None, "ci90": None,
    }
    return {
        "market": market, "label": MARKET_LABEL.get(market, market),
        "n_records": sample.n_records, "n_explore": sample.n_explore, "n_explore_distinct": sample.n_distinct,
        "n_monthly": n_monthly, "n_missing": n_missing, "n_raw_series": len(sample.frames),
        "n_effective": eff, "guard_n_raw": len(sample.frames), "guard_n_effective": eff,
        "effective_note": "只用月度选股的探索序列，按因子名、源码、参数、配置去重。同一写法取最近一次成功记录。"
                          "日频、周频、事件研究和只记摘要的试验保留在总账，未纳入月度校正。",
        "corr_threshold": CORR_THRESHOLD, "sr_var": sr_var,
        "pbo": pbo["pbo"], "pbo_n_splits": pbo["n_splits"], "pbo_T": pbo["T"], "pbo_N": pbo["N"],
        "pbo_lambda_median": pbo.get("lambda_median"), "common_periods": len(common),
        "t_ge2_actual": actual["n_pass"] if comparable else None, "t_ge2_tested": actual["n_tested"],
        "t_ge2_expected": null["expected"], "t_ge2_ci90": null["ci90"], "t_ge2_null": null,
    }


def analyze_candidates(cn_summary: dict, ledger: TrialLedger | None = None,
                       *, sample: MonthlyExploration | None = None) -> list[dict]:
    sample = sample or monthly_exploration("cn", ledger)
    return [candidate_dsr(c, cn_summary["n_effective"], cn_summary.get("sr_var"), sample=sample)
            for c in CANDIDATES]


def site_summary(report: dict) -> dict:
    """给网站用的精简摘要（白话字段，避免内部文件名）。"""
    markets = []
    for m in report["markets"]:
        markets.append({
            "market": m["market"],
            "label": m["label"],
            "trials": m["n_monthly"],
            "missingTrials": m["n_missing"],
            "commonPeriods": m["common_periods"],
            "tGe2Tested": m["t_ge2_tested"],
            "effectiveTrials": m["n_effective"],
            "pbo": m["pbo"],
            "tGe2Actual": m["t_ge2_actual"],
            "tGe2Expected": m["t_ge2_expected"],
            "tGe2Ci90": m["t_ge2_ci90"],
        })
    cands = []
    for c in report["candidates"]:
        cands.append({
            "id": c["id"],
            "label": c["label"],
            "factor": c["factor"],
            "dsr": c.get("dsr"),
            "nwT": c.get("nw_t"),
            "srPeriod": c.get("sr_period"),
            "issue": c.get("issue"),
            "varianceFallback": c.get("variance_fallback", False),
        })
    return _clean({
        "scope": "explore-monthly-v1",
        "partial": any(m["missingTrials"] or not m["trials"] for m in markets)
                   or any(c["issue"] for c in cands),
        "generatedAt": report["generatedAt"],
        "totalTrials": report["total_records"],
        "totalExploreDistinct": report["total_explore_distinct"],
        "markets": markets,
        "candidates": cands,
        "headline": report["headline"],
        "caveat": report["caveat"],
    })


def compose_headline(cn: dict | None, cands: list[dict]) -> tuple[str, str]:
    """结论第一段：「个数是否高于运气」与「挑选本身是否可靠」并列，好坏消息都写。

    返回 (headline, luck_line)。数字全部取自本次计算。
    """
    if cn and cn.get("n_missing"):
        msg = f"A 股有 {cn['n_missing']} 种月度探索序列缺失或核对失败，暂停多重检验。"
        return msg, msg
    if not cn:
        return "本次未包含 A 股。", "未计算 A 股运气对照。"
    if cn.get("t_ge2_actual") is None or cn.get("t_ge2_expected") is None:
        msg = "数据不足，未能完成 A 股运气对照。"
        return msg, msg
    act, exp, pbo = cn["t_ge2_actual"], cn["t_ge2_expected"], cn.get("pbo")
    ci = cn.get("t_ge2_ci90")
    if not ci or len(ci) != 2 or not all(x is not None and np.isfinite(x) for x in (act, exp, *ci)):
        msg = "运气对照缺少完整的模拟区间。"
        return msg, msg
    ci_txt = f"{ci[0]:.0f}–{ci[1]:.0f}"
    luck_line = (
        f"A 股探索区 {act} 个写法的主口径 t 值 ≥ 2；"
        f"若真实收益全为 0、只保留相关结构，预期约 {exp:.1f} 个（90% 区间 {ci_txt}）。"
    )

    if np.isfinite(ci[1]) and act > ci[1]:
        luck = f"A 股过 t 值 ≥ 2 的写法比纯运气多（{act} 个对 {ci_txt}），仍需独立验证"
    elif act < ci[0]:
        luck = f"A 股过 t 值 ≥ 2 的写法（{act} 个）低于纯运气区间（{ci_txt}）"
    else:
        luck = f"A 股过 t 值 ≥ 2 的写法（{act} 个）仍落在纯运气区间（{ci_txt}）里，说不上有规律"

    if pbo is None or not np.isfinite(pbo):
        pick = "因共同样本不足或分割后无法排序，过拟合概率无法估计"
    elif pbo > 0.5:
        pick = (f"但挑选本身不可靠（A 股过拟合概率 {pbo:.2f}，高于 0.5：样本内最好的写法，"
                "换一段样本后反而常常不如中位数）")
    elif pbo >= 0.4:
        pick = f"但挑选的信息量有限（A 股过拟合概率 {pbo:.2f}，接近 0.5）"
    else:
        pick = f"A 股样本内估计的过拟合概率为 {pbo:.2f}，低于 0.5"

    dsr_vals = [float(c["dsr"]) for c in cands if c.get("dsr") is not None and np.isfinite(c["dsr"])]
    if dsr_vals:
        lo, hi = min(dsr_vals), max(dsr_vals)
        rng_txt = f"{lo:.2f}" if abs(hi - lo) < 0.005 else f"{lo:.2f}–{hi:.2f}"
        n = len(dsr_vals)
        who = "三个候选" if n == 3 else f"{n} 个候选"
        if hi < DSR_THRESHOLD:
            dsr = (f"{who}的紧缩夏普 {rng_txt} 都低于常用门槛 {DSR_THRESHOLD:.2f}，"
                   "不能排除是挑出来的好看")
        elif lo >= DSR_THRESHOLD:
            dsr = f"{who}的紧缩夏普 {rng_txt} 都达到常用门槛 {DSR_THRESHOLD:.2f}"
        else:
            n_ok = sum(1 for v in dsr_vals if v >= DSR_THRESHOLD)
            dsr = (f"{who}的紧缩夏普 {rng_txt}，只有 {n_ok} 个达到常用门槛 {DSR_THRESHOLD:.2f}，"
                   "其余不能排除是挑出来的好看")
    else:
        dsr = "候选的紧缩夏普未能算出"

    headline = f"{luck}。{pick}。{dsr}。能不能用，要看没看过的数据和之后的记账。"
    return headline, luck_line


def build(markets: tuple[str, ...] = MARKETS, n_sims: int = NULL_SIMS,
          ledger: TrialLedger | None = None) -> dict:
    ledger = ledger or TrialLedger()
    samples = {m: monthly_exploration(m, ledger) for m in markets}
    per = [analyze_market(m, n_sims=n_sims, sample=samples[m]) for m in markets]
    cn = next((m for m in per if m["market"] == "cn"), None)
    cands = analyze_candidates(cn, sample=samples["cn"]) if cn else []
    total_records = sum(m["n_records"] for m in per)
    total_explore = sum(m["n_explore_distinct"] for m in per)

    headline, luck_line = compose_headline(cn, cands)

    return {
        "generatedAt": pd.Timestamp.now(tz="UTC").isoformat(timespec="seconds"),
        "n_sims": n_sims,
        "total_records": total_records,
        "total_explore_distinct": total_explore,
        "markets": per,
        "candidates": cands,
        "headline": headline,
        "luck_line": luck_line,
        "caveat": (
            "有效试验数按月度收益 |相关|>0.7 聚类，不是独立试验的精确等价；"
            "实际过线数和模拟共用各写法都有观测的月份。过拟合概率用组合对称交叉验证，列数少或重叠期短时不稳定。"
            "运气模拟保留了截面相关与块自相关，但把真实效应一律当成 0，且未模拟选股规则本身。"
        ),
        "method": {
            "effective_trials": "average-linkage |corr| clustering, cut at 0.7",
            "dsr": "Bailey–López de Prado Deflated Sharpe, N = explore effective trials",
            "pbo": "CSCV Bailey et al. 2017, n_blocks=16",
            "null_t_ge2": "demeaned circular block bootstrap, block=6, NW t≥2",
        },
    }


def _fmt(x, nd=2):
    if x is None or (isinstance(x, float) and not np.isfinite(x)):
        return "—"
    return f"{x:.{nd}f}"


def _dsr_gate_note(cands: list[dict]) -> str:
    vals = [float(c["dsr"]) for c in cands if c.get("dsr") is not None and np.isfinite(c["dsr"])]
    if not vals:
        return "候选紧缩夏普未能算出。"
    n_ok = sum(1 for v in vals if v >= DSR_THRESHOLD)
    if n_ok == 0:
        return f"{len(vals)} 个候选都没到。"
    if n_ok == len(vals):
        return f"{len(vals)} 个候选都达到。"
    return f"{len(vals)} 个候选中 {n_ok} 个达到。"


def render_markdown(report: dict) -> str:
    lines = [
        "# 因子挖掘多重检验总报告",
        "",
        f"生成于 {report['generatedAt']}。只读登记簿，可复现：",
        "`cd research-py && uv run python -m factorlab.multiple`。",
        "",
        "## 先说结论",
        "",
        report["headline"],
        "",
        report["luck_line"],
        "",
        f"所选市场登记记录合计 **{report['total_records']}** 次，"
        f"探索区去重后 **{report['total_explore_distinct']}** 种写法。",
        "",
        "## 各市场：试了多少次、有多少「独立」",
        "",
        "| 市场 | 登记次数 | 探索区去重 | 月度写法 / 缺件 | 共同期数 | 有效试验数 | 过拟合概率 PBO | t 值 ≥ 2 的写法 | 运气预期（90% 区间） |",
        "|---|---:|---:|---:|---:|---:|---:|---:|---|",
    ]
    for m in report["markets"]:
        ci = m.get("t_ge2_ci90") or [None, None]
        lines.append(
            f"| {m['label']} | {m['n_records']} | {m['n_explore_distinct']} | {m['n_monthly']} / {m['n_missing']} | "
            f"{m['common_periods']} | {_fmt(m['n_effective'], 0)} | {_fmt(m['pbo'], 3)} | {_fmt(m['t_ge2_actual'], 0)} | "
            f"{_fmt(m['t_ge2_expected'], 1)}（{_fmt(ci[0], 0)}–{_fmt(ci[1], 0)}） |"
        )
    lines += [
        "",
        "### 有效试验数口径说明",
        "",
        report["markets"][0]["effective_note"] if report["markets"] else "",
        "",
        "「有效试验数」：把各写法的月度超额收益序列两两算相关系数，"
        f"|相关| > {CORR_THRESHOLD} 的并成一簇，簇数即有效试验数"
        "（方向相反但同步的信号算同一簇）。它小于「登记次数」，因为很多写法其实在测同一件事。",
        "",
        "「过拟合概率」（PBO）：把样本拆成许多半半组合，"
        "看「样本内夏普最好的写法」在样本外是否常常差于中位数；接近 0.5 表示挑选几乎无预测力，"
        "明显低于 0.5 才说明样本内冠军样本外仍倾向更好。",
        "",
        "## 三个锁箱候选的紧缩夏普（DSR）",
        "",
        "紧缩夏普按试验次数校正选择偏差，衡量候选夏普超过零假设下预期最高夏普的把握。"
        f"参考线为 {DSR_THRESHOLD:.2f}，{_dsr_gate_note(report['candidates'])}"
        "校正采用 A 股月度选股探索区的有效试验数。"
        "以下候选使用 1/(T−1) 代替无法估计或非正的夏普方差 " +
        ("、".join(c["id"] for c in report["candidates"] if c.get("variance_fallback")) or "无") + "。",
        "",
        "| 候选 | 判定序列 | 期数 | 每期夏普 | t 值（Newey–West） | 有效 N | DSR |",
        "|---|---|---:|---:|---:|---:|---:|",
    ]
    for c in report["candidates"]:
        col = "市值加权超额" if c["column"] == "tmu_cap" else "等权超额"
        lines.append(
            f"| {c['id']} {c['label']}（{c['factor']}） | {col} | {c.get('T', 0)} | "
            f"{_fmt(c.get('sr_period'), 4)} | {_fmt(c.get('nw_t'), 2)} | "
            f"{_fmt(c.get('n_effective_used'), 0)} | {_fmt(c.get('dsr'), 3)} |"
        )

    # 手工核对：抽 K1
    hand = next((c for c in report["candidates"] if c["id"] == "K1"), None)
    for candidate in report["candidates"]:
        if candidate.get("issue"):
            lines.append(f"\n{candidate['id']} {candidate['issue']}。")
    if hand and hand.get("dsr") is not None:
        lines += [
            "",
            "### 手工核对（K1 盈余惊喜）",
            "",
            f"- 序列列 `tmu_cap`，T = {hand['T']}，"
            f"mean = {hand['mean']:.6f}，每期夏普 sr = mean/std = {hand['sr_period']:.6f}。",
            f"- NW t（与登记簿 `tmu_cap_t_nw`）= {hand['nw_t']:.6f}"
            f"（登记 {hand.get('stats_tmu_cap_t_nw')}）。",
            f"- 有效试验数 N_eff = {hand['n_effective_used']:.0f}，"
            f"使用的方差 sr_var = {hand['sr_var']:.6f}。",
            f"- DSR = Φ( (sr − E[max SR | N_eff, sr_var]) · √(T−1) / √(1 − skew·sr + (kurt−1)/4 · sr²) )"
            f" = **{hand['dsr']:.6f}**。",
            "",
            "复现：`uv run python -c \"from factorlab.multiple import build; "
            "print(build()['candidates'][0]['dsr'])\"`。",
        ]

    lines += [
        "",
        "## 「靠运气能过 t 值 ≥ 2」的预期",
        "",
        "原假设：所有写法的真实月均超额 = 0，但截面相关、块内自相关与各写法波动率与数据里看到的一样。"
        f"对去均值后的收益矩阵做循环块自助（块长 {NULL_BLOCK} 个月，{report['n_sims']} 次），"
        "每次数有多少列的 Newey–West t ≥ 2，得到预期个数与 90% 区间；再与探索区实际个数对比。",
        "",
    ]
    for m in report["markets"]:
        lines.append(
            f"- **{m['label']}**：实际 {_fmt(m['t_ge2_actual'], 0)} / {m['t_ge2_tested']}；"
            f"运气预期 {_fmt(m['t_ge2_expected'], 2)}，"
            f"90% 区间 {_fmt((m.get('t_ge2_ci90') or [None, None])[0], 0)}"
            f"–{_fmt((m.get('t_ge2_ci90') or [None, None])[1], 0)}。"
        )

    lines += [
        "",
        "## 局限",
        "",
        report["caveat"],
        "",
        "- 港股、美股个股数据有幸存者偏差，PBO / t 计数不能单独当采用依据。",
        "- 仅用探索区资料，不能据此判断锁箱确认结果或是否采用。",
        "- K3 换手波动的判定口径是等权超额（事后想到的口径），DSR 用该序列；有效 N 仍按主口径矩阵聚类。",
        "",
        "## 参考",
        "",
        "- Bailey & López de Prado, *The Deflated Sharpe Ratio*",
        "- Bailey et al., *The Probability of Backtest Overfitting*（CSCV）",
        "- 本仓库宏观攻守过拟合审计：`docs/research/overfit-audit-2026-11-26/`",
        "",
    ]
    return "\n".join(lines)


def write_outputs(report: dict, md_path: Path = REPORT_MD, json_path: Path = REPORT_JSON) -> None:
    md_path.parent.mkdir(parents=True, exist_ok=True)
    md_path.write_text(render_markdown(report), encoding="utf-8")
    json_path.write_text(json.dumps(_clean(report), ensure_ascii=False, indent=2, allow_nan=False) + "\n", encoding="utf-8")


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description="因子挖掘多重检验总报告")
    p.add_argument("--market", choices=[*MARKETS, "all"], default="all")
    p.add_argument("--sims", type=int, default=NULL_SIMS, help="原假设块自助次数")
    p.add_argument("--json-only", action="store_true", help="只打印 JSON，不写 Markdown")
    args = p.parse_args(argv)
    markets = MARKETS if args.market == "all" else (args.market,)
    report = build(markets=markets, n_sims=args.sims)
    if not args.json_only:
        write_outputs(report)
        print(f"已写 {REPORT_MD.relative_to(ROOT)} 与 {REPORT_JSON.relative_to(ROOT)}")
    print(json.dumps(site_summary(report), ensure_ascii=False, indent=2, allow_nan=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
