"""Independently reproduce L-158 from the supplied daily leg NAVs and frozen SPEC."""
import json
from pathlib import Path

import numpy as np
import pandas as pd

SOURCE = Path("/private/tmp/bwrb/legs/legs.csv")
DEST = Path(__file__).with_name("verify.json")
LEGS = ["标普", "规则③", "管理期货", "转债双低", "红利低波", "规则④", "国债", "黄金"]
DESIGNS = {
    "P0": [40,40,0,10,5,5,0,0], "D1": [65,0,15,10,5,5,0,0],
    "D2": [40,30,10,10,5,5,0,0], "D3": [70,0,10,10,5,5,0,0],
    "D4": [35,35,0,10,15,5,0,0], "D5": [35,35,0,10,10,5,5,0],
    "D6": [40,35,0,10,5,0,5,5], "D7": [40,40,0,10,10,0,0,0],
    "D8": [45,45,0,0,10,0,0,0],
}
COLUMNS = list(dict.fromkeys(LEGS + ["中证转债", "沪深300", "货币基金"]))
MAIN = {"D2", "D5", "D7"}
WINDOWS = ["2005-12-30", "2009-12-31", "2015-12-31", "2019-12-31", "2008段"]
JUDGE = WINDOWS[2:4]
COST = .001


def weight_matrix():
    design = np.zeros((len(COLUMNS), len(DESIGNS)))
    design[:len(LEGS)] = np.array(list(DESIGNS.values())).T / 100
    comparison = np.zeros_like(design)
    passive_legs = ["标普", "标普", "标普", "中证转债", "沪深300", "沪深300", "国债", "黄金"]
    for i, col in enumerate(passive_legs):
        comparison[COLUMNS.index(col)] += design[i]
    mixes = np.zeros((len(COLUMNS), 21))
    mixes[COLUMNS.index("标普")] = np.arange(21) * .05
    mixes[COLUMNS.index("货币基金")] = 1 - mixes[0]
    # P0's same-market benchmark is also the fixed 80/10/10 benchmark.
    matrix = np.column_stack((design, comparison, mixes))
    np.testing.assert_allclose(matrix.sum(axis=0), 1)
    return matrix


def paths(prices, dates, weights, month):
    """Hold shares between closes. On a reset close, pay fees and buy target weights."""
    in_month = np.flatnonzero(dates.month == month)
    resets = in_month[np.r_[True, np.diff(dates.year[in_month]) != 0]] if len(in_month) else in_month
    resets = resets[resets > 0]
    boundaries = np.unique(np.r_[0, resets, len(dates) - 1])
    paths = np.ones((len(dates), weights.shape[1]))
    capital = paths[0].copy()
    for first, last in zip(boundaries[:-1], boundaries[1:]):
        relative = prices[first:last+1] / prices[first]
        growth = relative @ weights
        paths[first:last+1] = growth * capital
        if last in resets:
            closing_weights = relative[-1, :, None] * weights / growth[-1]
            turnover = np.abs(closing_weights - weights).sum(axis=0)
            capital = paths[last] * (1 - COST * turnover)
            paths[last] = capital
    return paths


def stats(nav, year_fraction):
    annual = np.expm1(np.log(nav[-1] / nav[0]) / year_fraction)
    drawdown = np.min(nav / np.maximum.accumulate(nav, axis=0), axis=0) - 1
    return np.stack((annual, drawdown), axis=-1) * 100


def metric(pair):
    return dict(zip(("annual_pct", "mdd_pct"), map(float, pair)))


def difference(pair, ref):
    return np.array([pair[0] - ref[0], ref[1] - pair[1]])


def diff_record(diff):
    return {"annual_diff_pp": float(diff[0]), "deeper_mdd_pp": float(diff[1])}


def passes(diff, floor):
    return bool(diff[0] - diff[1] > 1e-10 and diff[0] + 1e-10 >= floor)


def evaluate(stats_by_window, ix, start_keys):
    n = len(DESIGNS)
    records, passed = {}, {}
    for key, all_stats in stats_by_window.items():
        candidate = all_stats[ix]
        same = difference(candidate, all_stats[n + ix])
        p0 = difference(candidate, all_stats[0])
        passed[key] = passes(same, -1)
        if key in WINDOWS:
            records[key] = {**metric(candidate), "same_market": metric(all_stats[n + ix]),
                            "vs_same_market": diff_record(same), "vs_p0": diff_record(p0)}
    count = sum(passed[key] for key in start_keys)
    cond1 = count >= 15 and all(passed[key] for key in JUDGE)
    cond2 = all(passes(difference(stats_by_window[key][ix], stats_by_window[key][0]), -.3)
                for key in JUDGE)
    return {"windows": records, "passes_17": count, "condition1": cond1, "condition2": cond2,
            "passed_start_years": [int(key[:4])+1 for key in start_keys if passed[key]]}


def bootstrap(nav, years):
    log_returns = np.diff(np.log(nav[:, :len(DESIGNS)]), axis=0)
    n, k = log_returns.shape
    rng = np.random.default_rng(158)
    hits = np.zeros(k, dtype=int)
    for offset in range(0, 2000, 12):
        batch = min(12, 2000-offset)
        starts = rng.integers(0, n-126+1, size=(batch, (n+125)//126))
        sample = (starts[:, :, None] + np.arange(126)).reshape(batch, -1)[:, :n]
        logs = np.cumsum(log_returns[sample], axis=1)
        annual = np.expm1(logs[:, -1] / years)
        peaks = np.maximum(0, np.maximum.accumulate(logs, axis=1))
        mdd = np.expm1((logs-peaks).min(axis=1))
        hits += (annual - annual[:, :1] + mdd - mdd[:, :1] > 1e-12).sum(axis=0)
    return hits / 2000


def main():
    data = pd.read_csv(SOURCE, index_col=0, parse_dates=True).loc[:"2026-11-27"]
    assert data.index.is_monotonic_increasing and not data.index.has_duplicates
    assert np.isfinite(data).all().all() and (data > 0).all().all()
    weights = weight_matrix()
    n = len(DESIGNS)
    base = data[COLUMNS].to_numpy()
    positions = {}
    for year in range(2006, 2023):
        i = int(data.index.searchsorted(f"{year-1}-12-31", side="right")-1)
        positions[data.index[i].strftime("%Y-%m-%d")] = (i, len(data)-1)
    start_keys = list(positions)
    positions["2008段"] = (data.index.get_loc("2007-10-31"), data.index.get_loc("2009-12-31"))
    assert all(key in positions for key in WINDOWS)

    sets, boot = {}, {}
    for scenario in ["base", "trend_stress", "february", "rule4_alt", "no_dividend_factor", "qdii"]:
        prices = base.copy()
        if scenario == "trend_stress":
            prices[:, 2] = data["管理期货压力"]
        if scenario == "rule4_alt":
            prices[:, 5] = data["规则④_000922"]
        if scenario == "no_dividend_factor":
            prices[:, 4] = data["沪深300"]
        if scenario == "qdii":
            elapsed = (data.index - data.index[0]).days.to_numpy() / 365.25
            prices[:, :2] *= (1-.0075) ** elapsed[:, None]
        window_stats = {}
        for key, (start, end) in positions.items():
            dates = data.index[start:end+1]
            nav = paths(prices[start:end+1], dates, weights, 2 if scenario == "february" else 1)
            years = (dates[-1]-dates[0]).days / 365.25
            window_stats[key] = stats(nav, years)
            if scenario == "base" and key in (WINDOWS[0], WINDOWS[2]):
                boot[key] = bootstrap(nav, years)
        sets[scenario] = window_stats

    base_stats = sets["base"]
    candidates = {}
    for i, (name, design) in enumerate(DESIGNS.items()):
        result = evaluate(base_stats, i, start_keys)
        mdd_gaps = abs(base_stats[WINDOWS[0]][2*n:, 1] - base_stats[WINDOWS[0]][i, 1])
        mix = int(np.flatnonzero(mdd_gaps <= mdd_gaps.min()+1e-10)[0])
        cash = {key: metric(base_stats[key][2*n+mix]) for key in WINDOWS}
        result["matched_cash"] = {"sp500_pct": mix*5, "windows": cash}
        stress = {}
        for scenario in ("trend_stress", "february", "rule4_alt"):
            sub = evaluate(sets[scenario], i, start_keys)
            stress[scenario] = sub
        result["stress"] = stress
        odds = {key: float(values[i]) for key, values in boot.items()}
        result["bootstrap_fraction"] = odds
        conditions = [result["condition1"], result["condition2"],
                      bool(base_stats["2008段"][0,1]-base_stats["2008段"][i,1] <= 3+1e-10),
                      all(result["windows"][k]["annual_pct"] >= cash[k]["annual_pct"]-1e-10 for k in JUDGE),
                      all(v["condition1"] and v["condition2"] for v in stress.values()),
                      odds[WINDOWS[2]] >= .80]
        result["conditions_1_to_6"] = conditions
        result["all_pass"] = all(conditions)
        result["eligible_for_replacement"] = name in MAIN and all(conditions)
        for scenario in ("no_dividend_factor", "qdii"):
            result[scenario] = evaluate(sets[scenario], i, start_keys)
        result["premium_9_to_0_loss_pct_range"] = [
            (design[0] + exposure*design[1])*9/109 for exposure in (.30, 1.0)]
        candidates[name] = result
    output = {
        "input_rows": len(data), "design_order": list(DESIGNS), "legs": LEGS, "weights_pct": DESIGNS,
        "units": "收益和最大回撤用百分数，回撤为负；回撤加深=基准回撤−候选回撤，正数表示候选更差。",
        "choices": [
            "每个窗口起始收盘以目标权重和净值1建仓，不计首次建仓费。每年首个指定月份数据日收盘按当日漂移权重与目标之差的绝对值之和收0.1%（买、卖两边），费后恢复目标。以给定净值表日期为交易日。",
            "年化按实际日历天数/365.25计算；日末净值含当日再平衡费用。2008段用SPEC明确日期并重设初始权重。17起点均取上年最后交易日。",
            "各压力档分别独立运行，P0及同市场持有也按同档规则；判定第2、6条严格大于，数值舍入误差不算胜。P0自比亦照算。",
            "自助法抽取有放回、可重叠的连续126日配对收益块；不环绕，从完整有效起点等概率抽，截尾至原样本长度；在块拼接处继续累积并包含初始净值1，年化沿用原窗口年数。每个窗口重置NumPy default_rng(158)。",
            "红利替换仅针对红利腿。QDII费敏感性给标普和整条规则③按日历时长复合扣0.75%/年，含对应基准股票；不能从合成净值还原③每日实际股票仓位。",
            "9%溢价归零的即时损失为实际购买股票净资产权重×9/109；③持股份额未知，按30%–100%列范围，只用于一次性情景，不计入回测。",
            "同回撤对照使用21个固定股比，2005窗口定一次，全窗口沿用。全过与可建议替换分别列出。",
        ],
        "fixed_80_10_10": {k: metric(base_stats[k][n]) for k in WINDOWS},
        "candidates": candidates,
    }
    DEST.write_text(json.dumps(output, ensure_ascii=False, indent=2, allow_nan=False)+"\n")
    for name, result in candidates.items():
        print(name, result["passes_17"], result["conditions_1_to_6"], result["bootstrap_fraction"])


if __name__ == "__main__":
    main()
