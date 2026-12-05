"""L-129 第一实现：标准库记账与门槛，NumPy 仅提供预注册种子的随机数。"""
import csv
import hashlib
import json
import math
import pathlib
import statistics

import numpy as np

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[2]
CACHE = ROOT / ".local" / "minvol-intl"
START = "2002-01"
END = "2026-10"
BASE = "2001-12"
MIN_FEE = 0.002 / 12
PARENT_FEE = 0.0007 / 12
EXTRA_COST = 0.003 / 12
WINDOWS = {
    "full": (START, END),
    "first_half": ("2002-01", "2014-05"),
    "second_half": ("2014-06", END),
    "live_2010": ("2010-01", END),
    "recent_2015": ("2015-01", END),
    "from_2020": ("2020-01", END),
    "from_2023": ("2023-01", END),
}


def months(start, end):
    year, month = map(int, start.split("-"))
    end_year, end_month = map(int, end.split("-"))
    value = year * 12 + month - 1
    last = end_year * 12 + end_month - 1
    return [f"{item // 12:04d}-{item % 12 + 1:02d}" for item in range(value, last + 1)]


RETURN_MONTHS = months(START, END)
BASE_MONTHS = months(BASE, END)


def mean(values):
    return math.fsum(values) / len(values)


def sample_sd(values):
    average = mean(values)
    return math.sqrt(math.fsum((value - average) ** 2 for value in values) / (len(values) - 1))


def stats(returns, cash):
    nav = 1.0
    peak = 1.0
    mdd = 0.0
    for value in returns:
        nav *= 1.0 + value
        peak = max(peak, nav)
        mdd = min(mdd, nav / peak - 1.0)
    excess = [value - risk_free for value, risk_free in zip(returns, cash)]
    sd = sample_sd(excess)
    return {
        "n": len(returns),
        "total_return": nav - 1.0,
        "annualized": nav ** (12.0 / len(returns)) - 1.0,
        "mdd": mdd,
        "annualized_vol": sample_sd(returns) * math.sqrt(12.0),
        "sharpe": mean(excess) / sd * math.sqrt(12.0),
    }


def window_indices(name):
    start, end = WINDOWS[name]
    return [index for index, month in enumerate(RETURN_MONTHS) if start <= month <= end]


def take(values, indices):
    return [values[index] for index in indices]


def strategy_stats(strategies, cash, indices):
    return {name: stats(take(values, indices), take(cash, indices))
            for name, values in strategies.items() if isinstance(values, list)}


def comparison(strategies, cash, indices, candidate="M", benchmark="B"):
    result = strategy_stats(strategies, cash, indices)
    result["annualized_diff"] = result[candidate]["annualized"] - result[benchmark]["annualized"]
    result["mdd_diff"] = result[candidate]["mdd"] - result[benchmark]["mdd"]
    result["sharpe_diff"] = result[candidate]["sharpe"] - result[benchmark]["sharpe"]
    return result


def nav_path(returns):
    result = [1.0]
    for value in returns:
        result.append(result[-1] * (1.0 + value))
    return result


def month_at_nav_index(index):
    return BASE if index == 0 else RETURN_MONTHS[index - 1]


def crises(candidate, benchmark):
    c_nav = nav_path(candidate)
    b_nav = nav_path(benchmark)
    peak = 0
    trough = 0
    drawing_down = False
    episodes = []

    def record(recovery):
        drawdown = b_nav[trough] / b_nav[peak] - 1.0
        if drawdown > -0.20:
            return
        indices = list(range(peak, trough))
        c_log = math.fsum(math.log1p(candidate[index]) for index in indices)
        b_log = math.fsum(math.log1p(benchmark[index]) for index in indices)
        episodes.append({
            "peak": month_at_nav_index(peak),
            "trough": month_at_nav_index(trough),
            "recovery": month_at_nav_index(recovery) if recovery is not None else None,
            "peak_nav_index": peak,
            "trough_nav_index": trough,
            "n_returns": len(indices),
            "B_drawdown": drawdown,
            "C1_segment_return": math.exp(c_log) - 1.0,
            "B_segment_return": math.exp(b_log) - 1.0,
            "defense_contribution": c_log - b_log,
        })

    for index in range(1, len(b_nav)):
        if b_nav[index] >= b_nav[peak]:
            if drawing_down:
                record(index)
            peak = index
            trough = index
            drawing_down = False
        else:
            drawing_down = True
            if b_nav[index] < b_nav[trough]:
                trough = index
    if drawing_down:
        record(None)
    return episodes


def stationary_p(differences, reps=5000, block=12, seed=20261205):
    rng = np.random.default_rng(seed)
    n = len(differences)
    probability = 1.0 / block
    count = 0
    for _ in range(reps):
        indices = [0] * n
        indices[0] = int(rng.integers(n))
        uniforms = rng.random(n)
        starts = rng.integers(n, size=n)
        for position in range(1, n):
            indices[position] = (int(starts[position]) if uniforms[position] < probability
                                 else (indices[position - 1] + 1) % n)
        if mean([differences[index] for index in indices]) <= 0.0:
            count += 1
    return {
        "mean_monthly_difference": mean(differences),
        "average_block_length": block,
        "reps": reps,
        "seed": seed,
        "nonpositive_bootstrap_means": count,
        "p": (1.0 + count) / (reps + 1.0),
        "p_formula": "(1 + #{平稳块自助均值 <= 0}) / (5000 + 1)",
    }


def sign_p(successes, n):
    return math.fsum(math.comb(n, value) for value in range(successes, n + 1)) / (2.0 ** n)


def holm(p_values):
    ordered = sorted(p_values, key=lambda key: (p_values[key], key))
    result = {}
    previous = 0.0
    for index, key in enumerate(ordered):
        adjusted = min(1.0, max(previous, (len(ordered) - index) * p_values[key]))
        result[key] = adjusted
        previous = adjusted
    return result


def verdict(main_pass, robustness):
    if not main_pass:
        return "不通过"
    return "历史通过" if all(robustness.values()) else "部分成立（历史）"


def load_inputs():
    manifest_raw = (HERE / "inputs-manifest.json").read_bytes()
    manifest = json.loads(manifest_raw)
    if manifest["quality_gate"]["cancelled"]:
        raise RuntimeError("SPEC 质量门槛触发取消，不得计算收益")

    def observations(series):
        raw = (CACHE / series["file"]).read_bytes()
        if hashlib.sha256(raw).hexdigest() != series["sha256"]:
            raise ValueError(f"输入 SHA-256 不一致：{series['file']}")
        rows = json.loads(raw).get("indexes", {}).get("INDEX_LEVELS", [])
        levels = {f"{str(row['calc_date'])[:4]}-{str(row['calc_date'])[4:6]}": float(row["level_eod"])
                  for row in rows}
        return [levels[month] for month in BASE_MONTHS]

    series = {}
    for role in ("candidate_regions", "report_items"):
        for group in manifest[role]:
            for kind, item in group["series"].items():
                series[f"{group['key']}.{kind}"] = observations(item)
    cash_raw = (CACHE / manifest["fred"]["file"]).read_bytes()
    if hashlib.sha256(cash_raw).hexdigest() != manifest["fred"]["sha256"]:
        raise ValueError("TB3MS SHA-256 不一致")
    rates = {}
    for row in list(csv.reader(cash_raw.decode("utf-8-sig").splitlines()))[1:]:
        try:
            rates[row[0][:7]] = float(row[1])
        except ValueError:
            continue
    cash = [rates[month] / 100.0 / 12.0 for month in months(BASE, "2026-09")]
    return manifest, hashlib.sha256(manifest_raw).hexdigest(), series, cash


def returns(levels, fee=0.0):
    return [current / previous - 1.0 - fee for previous, current in zip(levels, levels[1:])]


def main():
    manifest, manifest_sha, series, cash = load_inputs()
    eligible = manifest["quality_gate"]["eligible_regions"]
    names = {group["key"]: group["name"] for group in manifest["candidate_regions"]}
    regional_returns = {}
    quality_returns = {}
    for key in eligible:
        m = returns(series[f"{key}.min_vol"], MIN_FEE)
        h = returns(series[f"{key}.parent"], PARENT_FEE)
        regional_returns[key] = {
            "M": m,
            "H": h,
            "B": [0.8 * value + 0.2 * risk_free for value, risk_free in zip(h, cash)],
            "M_cost": [value - EXTRA_COST for value in m],
        }
        quality_returns[key] = returns(series[f"{key}.quality"])
    for key, values in regional_returns.items():
        m_vol = sample_sd(values["M"]) * math.sqrt(12.0)
        h_vol = sample_sd(values["H"]) * math.sqrt(12.0)
        k = m_vol / h_vol
        values["V"] = [k * value + (1.0 - k) * risk_free
                       for value, risk_free in zip(values["H"], cash)]
        values["k"] = k
        values["M_vol"] = m_vol
        values["H_vol"] = h_vol

    c1_strategies = {
        name: [mean([regional_returns[key][name][index] for key in eligible]) for index in range(len(RETURN_MONTHS))]
        for name in ("M", "B", "H", "V")
    }
    c1_strategies["M_cost"] = [mean([regional_returns[key]["M_cost"][index] for key in eligible])
                                for index in range(len(RETURN_MONTHS))]
    c1_windows = {}
    for window in WINDOWS:
        compared = comparison(c1_strategies, cash, window_indices(window), "M", "B")
        compared["annualized_vs_V"] = compared["M"]["annualized"] - compared["V"]["annualized"]
        compared["annualized_vs_H"] = compared["M"]["annualized"] - compared["H"]["annualized"]
        compared["mdd_vs_H"] = compared["M"]["mdd"] - compared["H"]["mdd"]
        c1_windows[window] = compared

    regions = {}
    for key in eligible:
        values = regional_returns[key]
        windows = {window: comparison(values, cash, window_indices(window))
                   for window in ("full", "first_half", "second_half", "live_2010", "recent_2015")}
        cost = comparison(values, cash, window_indices("full"), "M_cost", "B")
        full = windows["full"]
        for window in windows.values():
            window["D1"] = window["annualized_diff"] >= 0.005
            window["D2"] = window["mdd_diff"] >= 0.0
            window["half_robust_pass"] = window["annualized_diff"] >= 0.0 and window["mdd_diff"] >= -0.03
            window["recent_robust_pass"] = window["annualized_diff"] >= -0.01 and window["mdd_diff"] >= -0.03
        cost["D1"] = cost["annualized_diff"] >= 0.005
        cost["D2"] = cost["mdd_diff"] >= 0.0
        cost["pass"] = cost["D1"] and cost["D2"]
        regions[key] = {
            "name": names[key],
            "k": values["k"],
            "M_annualized_vol": values["M_vol"],
            "H_annualized_vol": values["H_vol"],
            "windows": windows,
            "cost_r4": cost,
            "main_pass": full["D1"] and full["D2"],
        }

    full = c1_windows["full"]
    first = c1_windows["first_half"]
    second = c1_windows["second_half"]
    live = c1_windows["live_2010"]
    recent = c1_windows["recent_2015"]
    c1_cost = comparison(c1_strategies, cash, window_indices("full"), "M_cost", "B")
    c1_cost["D1"] = c1_cost["annualized_diff"] >= 0.005
    c1_cost["D2"] = c1_cost["mdd_diff"] >= 0.0
    c1_cost["pass"] = c1_cost["D1"] and c1_cost["D2"]
    episodes = crises(c1_strategies["M"], c1_strategies["B"])
    if not episodes:
        raise RuntimeError("B 没有跌幅至少 20% 的危机段，R3 无法照做")
    selected = max(episodes, key=lambda item: item["defense_contribution"])
    removed = set(range(selected["peak_nav_index"], selected["trough_nav_index"]))
    kept = [index for index in range(len(RETURN_MONTHS)) if index not in removed]
    r3_c1 = stats(take(c1_strategies["M"], kept), take(cash, kept))
    r3_b = stats(take(c1_strategies["B"], kept), take(cash, kept))
    r3 = {
        "crises": episodes,
        "selected": selected,
        "remaining_n": len(kept),
        "C1": r3_c1,
        "B": r3_b,
        "annualized_diff": r3_c1["annualized"] - r3_b["annualized"],
        "threshold": -0.005,
    }
    r3["pass"] = r3["annualized_diff"] >= r3["threshold"]

    d1 = full["annualized_diff"] >= 0.005
    d2 = full["mdd_diff"] >= 0.0
    d3 = full["annualized_vs_V"] >= 0.005
    r1_first = first["annualized_diff"] >= 0.0 and first["mdd_diff"] >= -0.03
    r1_second = second["annualized_diff"] >= 0.0 and second["mdd_diff"] >= -0.03
    r2 = live["annualized_diff"] >= 0.0 and live["mdd_diff"] >= -0.03
    r5 = recent["annualized_diff"] >= -0.01 and recent["mdd_diff"] >= -0.03
    differences = [value - benchmark for value, benchmark in zip(c1_strategies["M"], c1_strategies["B"])]
    c1_r6 = stationary_p(differences)
    x = 4 if len(eligible) == 5 else 3
    d1_successes = sum(region["windows"]["full"]["D1"] for region in regions.values())
    c2_r6 = {"successes_D1": d1_successes, "n_regions": len(eligible),
             "p": sign_p(d1_successes, len(eligible)),
             "p_formula": "P[Binomial(n, 0.5) >= D1 成功数]"}
    adjusted = holm({"C1": c1_r6["p"], "C2": c2_r6["p"]})
    c1_r6["p_holm"] = adjusted["C1"]
    c1_r6["pass"] = adjusted["C1"] <= 0.10
    c2_r6["p_holm"] = adjusted["C2"]
    c2_r6["pass"] = adjusted["C2"] <= 0.10

    c1_gates = {
        "D1": {"value": full["annualized_diff"], "threshold": 0.005, "pass": d1},
        "D2": {"value": full["mdd_diff"], "threshold": 0.0, "pass": d2},
        "D3": {"value": full["annualized_vs_V"], "threshold": 0.005, "pass": d3},
        "R1": {"first_half": {"annualized_diff": first["annualized_diff"], "mdd_diff": first["mdd_diff"], "pass": r1_first},
               "second_half": {"annualized_diff": second["annualized_diff"], "mdd_diff": second["mdd_diff"], "pass": r1_second},
               "pass": r1_first and r1_second},
        "R2": {"annualized_diff": live["annualized_diff"], "mdd_diff": live["mdd_diff"], "pass": r2},
        "R3": r3,
        "R4": c1_cost,
        "R5": {"annualized_diff": recent["annualized_diff"], "mdd_diff": recent["mdd_diff"], "pass": r5},
        "R6": c1_r6,
    }
    c1_main = d1 and d2 and d3
    c1_robustness = {key: c1_gates[key]["pass"] for key in ("R1", "R2", "R3", "R4", "R5", "R6")}

    counts = {
        "main": sum(region["main_pass"] for region in regions.values()),
        "first_half": sum(region["windows"]["first_half"]["half_robust_pass"] for region in regions.values()),
        "second_half": sum(region["windows"]["second_half"]["half_robust_pass"] for region in regions.values()),
        "live_2010": sum(region["windows"]["live_2010"]["half_robust_pass"] for region in regions.values()),
        "cost_r4": sum(region["cost_r4"]["pass"] for region in regions.values()),
        "recent_2015": sum(region["windows"]["recent_2015"]["recent_robust_pass"] for region in regions.values()),
    }
    c2_gates = {
        "main": {"count": counts["main"], "threshold": x, "pass": counts["main"] >= x},
        "R1": {"first_half_count": counts["first_half"], "second_half_count": counts["second_half"],
               "threshold_each": x - 1, "pass": counts["first_half"] >= x - 1 and counts["second_half"] >= x - 1},
        "R2": {"count": counts["live_2010"], "threshold": x, "pass": counts["live_2010"] >= x},
        "R4": {"count": counts["cost_r4"], "threshold": x - 1, "pass": counts["cost_r4"] >= x - 1},
        "R5": {"count": counts["recent_2015"], "threshold": x - 1, "pass": counts["recent_2015"] >= x - 1},
        "R6": c2_r6,
    }
    c2_main = c2_gates["main"]["pass"]
    c2_robustness = {key: c2_gates[key]["pass"] for key in ("R1", "R2", "R4", "R5", "R6")}

    e1_returns = [mean([0.5 * regional_returns[key]["M"][index] + 0.5 * quality_returns[key][index]
                        for key in eligible]) for index in range(len(RETURN_MONTHS))]
    e1 = comparison({"E1": e1_returns, "B": c1_strategies["B"]}, cash, window_indices("full"), "E1", "B")
    e1["leakage"] = "部分泄露：B-7 已用过海外盈利因子"
    e1["quality_fee"] = 0.0
    e2 = {}
    for group in manifest["report_items"]:
        key = group["key"]
        m = returns(series[f"{key}.min_vol"], MIN_FEE)
        h = returns(series[f"{key}.parent"], PARENT_FEE)
        b = [0.8 * value + 0.2 * risk_free for value, risk_free in zip(h, cash)]
        e2[key] = comparison({"M": m, "B": b, "H": h}, cash, window_indices("full"))
        e2[key]["name"] = group["name"]

    yearly = []
    for year in range(2002, 2027):
        indices = [index for index, month in enumerate(RETURN_MONTHS) if month.startswith(str(year))]
        c_stats = stats(take(c1_strategies["M"], indices), take(cash, indices))
        h_stats = stats(take(c1_strategies["H"], indices), take(cash, indices))
        yearly.append({"year": year, "n": len(indices), "C1_return": c_stats["total_return"],
                       "H_return": h_stats["total_return"],
                       "difference": c_stats["total_return"] - h_stats["total_return"]})
    e3_crises = {}
    for year in (2008, 2020, 2022):
        indices = [index for index, month in enumerate(RETURN_MONTHS) if month.startswith(str(year))]
        c_stats = stats(take(c1_strategies["M"], indices), take(cash, indices))
        h_stats = stats(take(c1_strategies["H"], indices), take(cash, indices))
        e3_crises[str(year)] = {"C1": c_stats, "H": h_stats,
                                "mdd_diff": c_stats["mdd"] - h_stats["mdd"],
                                "return_diff": c_stats["total_return"] - h_stats["total_return"]}

    c1_verdict = verdict(c1_main, c1_robustness)
    c2_verdict = verdict(c2_main, c2_robustness)
    result = {
        "study": "L-129",
        "spec_commit": manifest["spec_commit"],
        "input_manifest_sha256": manifest_sha,
        "method": {
            "base_month": BASE,
            "return_first": START,
            "return_last": END,
            "n_returns": len(RETURN_MONTHS),
            "min_vol_annual_fee": 0.002,
            "parent_annual_fee": 0.0007,
            "extra_cost_annual": 0.003,
            "sd_ddof": 1,
            "bootstrap": "循环平稳块；每位置以 1/12 概率另起随机块，否则顺序延续；首点随机；p 加一修正",
            "mdd_sign": "负值；MDD 差 = 候选 MDD − 对照 MDD，越大越浅",
        },
        "quality_gate": manifest["quality_gate"],
        "regions": regions,
        "C1": {
            "windows": c1_windows,
            "cost_r4": c1_cost,
            "gates": c1_gates,
            "main_pass": c1_main,
            "robustness": c1_robustness,
            "verdict": c1_verdict,
        },
        "C2": {
            "X": x,
            "counts": counts,
            "gates": c2_gates,
            "main_pass": c2_main,
            "robustness": c2_robustness,
            "verdict": c2_verdict,
        },
        "inference": {"raw_p": {"C1": c1_r6["p"], "C2": c2_r6["p"]}, "holm_p": adjusted,
                      "both_pass": c1_r6["pass"] and c2_r6["pass"]},
        "user_goal": {
            "C1_annualized": full["M"]["annualized"], "H_annualized": full["H"]["annualized"],
            "annualized_diff": full["annualized_vs_H"], "C1_mdd": full["M"]["mdd"],
            "H_mdd": full["H"]["mdd"], "mdd_diff": full["mdd_vs_H"],
            "annualized_not_lower": full["annualized_vs_H"] >= 0.0,
            "mdd_shallower": full["mdd_vs_H"] > 0.0,
        },
        "explorations": {
            "E1": e1,
            "E2": e2,
            "E3": {"yearly_C1_minus_H": yearly, "calendar_year_crises": e3_crises,
                   "note": "危机段按各日历年月初净值 1 起算；2026 逐年项仅 1–10 月"},
        },
        "conclusions": {"C1": c1_verdict, "C2": c2_verdict,
                        "us_forward_prereg_created": False,
                        "us_forward_reason": "C1 未判历史通过" if c1_verdict != "历史通过" else "需另写美国前推预注册"},
        "clarifications": ["CLARIFY-1.md"],
        "replication": None,
    }
    result["user_goal"]["both"] = result["user_goal"]["annualized_not_lower"] and result["user_goal"]["mdd_shallower"]
    (HERE / "results.json").write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"C1": c1_verdict, "C2": c2_verdict,
                      "C1_gates": {key: value["pass"] for key, value in c1_gates.items()},
                      "C2_gates": {key: value["pass"] for key, value in c2_gates.items()},
                      "full_C1": full["M"], "full_B": full["B"], "full_V": full["V"], "full_H": full["H"],
                      "annualized_diff": full["annualized_diff"], "mdd_diff": full["mdd_diff"],
                      "annualized_vs_V": full["annualized_vs_V"], "counts": counts,
                      "p": adjusted}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
