"""L-129 第二实现：NumPy 独立重写收益、组合、危机段、门槛与推断。"""
import csv
import hashlib
import json
import math
import pathlib

import numpy as np

HERE = pathlib.Path(__file__).resolve().parent
CACHE = HERE.parents[2] / ".local" / "minvol-intl"
TOLERANCE = 1e-9
MONTHS = np.array([f"{number // 12:04d}-{number % 12 + 1:02d}"
                   for number in np.arange(2002 * 12, 2026 * 12 + 10)])
BASE_MONTHS = np.array([f"{number // 12:04d}-{number % 12 + 1:02d}"
                        for number in np.arange(2001 * 12 + 11, 2026 * 12 + 10)])
BOUNDS = {
    "full": ("2002-01", "2026-10"),
    "first_half": ("2002-01", "2014-05"),
    "second_half": ("2014-06", "2026-10"),
    "live_2010": ("2010-01", "2026-10"),
    "recent_2015": ("2015-01", "2026-10"),
    "from_2020": ("2020-01", "2026-10"),
    "from_2023": ("2023-01", "2026-10"),
}


def idx(window):
    start, end = BOUNDS[window]
    return np.flatnonzero((MONTHS >= start) & (MONTHS <= end))


def metric(returns, cash):
    returns = np.asarray(returns, dtype=np.float64)
    cash = np.asarray(cash, dtype=np.float64)
    nav = np.cumprod(1.0 + returns)
    path = np.concatenate((np.ones(1), nav))
    peaks = np.maximum.accumulate(path)
    excess = returns - cash
    return {
        "n": int(returns.size),
        "total_return": float(nav[-1] - 1.0),
        "annualized": float(nav[-1] ** (12.0 / returns.size) - 1.0),
        "mdd": float(np.min(path / peaks - 1.0)),
        "annualized_vol": float(np.std(returns, ddof=1) * np.sqrt(12.0)),
        "sharpe": float(np.mean(excess) / np.std(excess, ddof=1) * np.sqrt(12.0)),
    }


def compare(strategies, cash, indices, candidate="M", benchmark="B"):
    out = {key: metric(values[indices], cash[indices]) for key, values in strategies.items()}
    out["annualized_diff"] = out[candidate]["annualized"] - out[benchmark]["annualized"]
    out["mdd_diff"] = out[candidate]["mdd"] - out[benchmark]["mdd"]
    out["sharpe_diff"] = out[candidate]["sharpe"] - out[benchmark]["sharpe"]
    return out


def raw_inputs():
    manifest_bytes = (HERE / "inputs-manifest.json").read_bytes()
    manifest = json.loads(manifest_bytes)
    assert not manifest["quality_gate"]["cancelled"]

    def get_levels(series):
        raw = (CACHE / series["file"]).read_bytes()
        assert hashlib.sha256(raw).hexdigest() == series["sha256"]
        rows = json.loads(raw)["indexes"]["INDEX_LEVELS"]
        mapping = {f"{str(row['calc_date'])[:4]}-{str(row['calc_date'])[4:6]}": np.float64(row["level_eod"])
                   for row in rows}
        return np.array([mapping[month] for month in BASE_MONTHS], dtype=np.float64)

    levels = {}
    for role in ("candidate_regions", "report_items"):
        for group in manifest[role]:
            for kind, series in group["series"].items():
                levels[f"{group['key']}.{kind}"] = get_levels(series)
    raw = (CACHE / manifest["fred"]["file"]).read_bytes()
    assert hashlib.sha256(raw).hexdigest() == manifest["fred"]["sha256"]
    rates = {}
    for row in list(csv.reader(raw.decode("utf-8-sig").splitlines()))[1:]:
        try:
            rates[row[0][:7]] = np.float64(row[1])
        except ValueError:
            continue
    lag_months = [f"{number // 12:04d}-{number % 12 + 1:02d}"
                  for number in np.arange(2001 * 12 + 11, 2026 * 12 + 9)]
    cash = np.array([rates[month] / 100.0 / 12.0 for month in lag_months], dtype=np.float64)
    return manifest, hashlib.sha256(manifest_bytes).hexdigest(), levels, cash


def net_returns(levels, fee=0.0):
    return levels[1:] / levels[:-1] - 1.0 - fee


def crisis_table(candidate, benchmark):
    c_nav = np.concatenate((np.ones(1), np.cumprod(1.0 + candidate)))
    b_nav = np.concatenate((np.ones(1), np.cumprod(1.0 + benchmark)))
    high = np.empty(b_nav.size, dtype=bool)
    running = -np.inf
    for position, value in enumerate(b_nav):
        high[position] = value >= running
        running = max(running, value)
    highs = np.flatnonzero(high)
    episodes = []
    for position, peak in enumerate(highs):
        recovered = position + 1 < len(highs)
        recovery = int(highs[position + 1]) if recovered else None
        stop = recovery if recovered else b_nav.size
        trough = int(peak + np.argmin(b_nav[peak:stop]))
        drawdown = float(b_nav[trough] / b_nav[peak] - 1.0)
        if drawdown <= -0.20:
            selected = np.arange(peak, trough)
            c_log = float(np.sum(np.log1p(candidate[selected])))
            b_log = float(np.sum(np.log1p(benchmark[selected])))
            label = lambda value: "2001-12" if value == 0 else str(MONTHS[value - 1])
            episodes.append({
                "peak": label(int(peak)),
                "trough": label(trough),
                "recovery": label(recovery) if recovered else None,
                "peak_nav_index": int(peak),
                "trough_nav_index": trough,
                "n_returns": int(selected.size),
                "B_drawdown": drawdown,
                "C1_segment_return": float(np.exp(c_log) - 1.0),
                "B_segment_return": float(np.exp(b_log) - 1.0),
                "defense_contribution": c_log - b_log,
            })
    return episodes


def bootstrap(differences):
    rng = np.random.default_rng(20261205)
    n = differences.size
    count = 0
    for _ in range(5000):
        sample = np.empty(n, dtype=np.int64)
        sample[0] = rng.integers(n)
        uniforms = rng.random(n)
        starts = rng.integers(n, size=n)
        for position in range(1, n):
            sample[position] = starts[position] if uniforms[position] < 1.0 / 12.0 else (sample[position - 1] + 1) % n
        count += int(np.mean(differences[sample]) <= 0.0)
    return {
        "mean_monthly_difference": float(np.mean(differences)),
        "average_block_length": 12,
        "reps": 5000,
        "seed": 20261205,
        "nonpositive_bootstrap_means": count,
        "p": (1.0 + count) / 5001.0,
        "p_formula": "(1 + #{平稳块自助均值 <= 0}) / (5000 + 1)",
    }


def holm(p_values):
    keys = sorted(p_values, key=lambda key: (p_values[key], key))
    output = {}
    running = 0.0
    for position, key in enumerate(keys):
        running = min(1.0, max(running, (len(keys) - position) * p_values[key]))
        output[key] = running
    return output


def grade(main, robustness):
    if not main:
        return "不通过"
    return "历史通过" if all(robustness.values()) else "部分成立（历史）"


def independent_result():
    manifest, manifest_sha, levels, cash = raw_inputs()
    eligible = manifest["quality_gate"]["eligible_regions"]
    names = {group["key"]: group["name"] for group in manifest["candidate_regions"]}
    arrays = {}
    quality = {}
    for key in eligible:
        m = net_returns(levels[f"{key}.min_vol"], 0.002 / 12.0)
        h = net_returns(levels[f"{key}.parent"], 0.0007 / 12.0)
        m_vol = float(np.std(m, ddof=1) * np.sqrt(12.0))
        h_vol = float(np.std(h, ddof=1) * np.sqrt(12.0))
        k = m_vol / h_vol
        arrays[key] = {
            "M": m,
            "H": h,
            "B": 0.8 * h + 0.2 * cash,
            "M_cost": m - 0.003 / 12.0,
            "V": k * h + (1.0 - k) * cash,
        }
        quality[key] = net_returns(levels[f"{key}.quality"])
        arrays[key]["_k"] = k
        arrays[key]["_m_vol"] = m_vol
        arrays[key]["_h_vol"] = h_vol
    portfolio = {name: np.mean(np.vstack([arrays[key][name] for key in eligible]), axis=0)
                 for name in ("M", "B", "H", "V", "M_cost")}

    c1_windows = {}
    for window in BOUNDS:
        item = compare(portfolio, cash, idx(window))
        item["annualized_vs_V"] = item["M"]["annualized"] - item["V"]["annualized"]
        item["annualized_vs_H"] = item["M"]["annualized"] - item["H"]["annualized"]
        item["mdd_vs_H"] = item["M"]["mdd"] - item["H"]["mdd"]
        c1_windows[window] = item

    regions = {}
    for key in eligible:
        values = {name: array for name, array in arrays[key].items() if not name.startswith("_")}
        windows = {}
        for window in ("full", "first_half", "second_half", "live_2010", "recent_2015"):
            item = compare(values, cash, idx(window))
            item["D1"] = bool(item["annualized_diff"] >= 0.005)
            item["D2"] = bool(item["mdd_diff"] >= 0.0)
            item["half_robust_pass"] = bool(item["annualized_diff"] >= 0.0 and item["mdd_diff"] >= -0.03)
            item["recent_robust_pass"] = bool(item["annualized_diff"] >= -0.01 and item["mdd_diff"] >= -0.03)
            windows[window] = item
        cost = compare(values, cash, idx("full"), "M_cost", "B")
        cost["D1"] = bool(cost["annualized_diff"] >= 0.005)
        cost["D2"] = bool(cost["mdd_diff"] >= 0.0)
        cost["pass"] = bool(cost["D1"] and cost["D2"])
        regions[key] = {
            "name": names[key],
            "k": arrays[key]["_k"],
            "M_annualized_vol": arrays[key]["_m_vol"],
            "H_annualized_vol": arrays[key]["_h_vol"],
            "windows": windows,
            "cost_r4": cost,
            "main_pass": bool(windows["full"]["D1"] and windows["full"]["D2"]),
        }

    full = c1_windows["full"]
    first = c1_windows["first_half"]
    second = c1_windows["second_half"]
    live = c1_windows["live_2010"]
    recent = c1_windows["recent_2015"]
    cost_c1 = compare(portfolio, cash, idx("full"), "M_cost", "B")
    cost_c1["D1"] = bool(cost_c1["annualized_diff"] >= 0.005)
    cost_c1["D2"] = bool(cost_c1["mdd_diff"] >= 0.0)
    cost_c1["pass"] = bool(cost_c1["D1"] and cost_c1["D2"])
    episodes = crisis_table(portfolio["M"], portfolio["B"])
    chosen = max(episodes, key=lambda item: item["defense_contribution"])
    keep = np.ones(MONTHS.size, dtype=bool)
    keep[np.arange(chosen["peak_nav_index"], chosen["trough_nav_index"])] = False
    kept = np.flatnonzero(keep)
    r3_c = metric(portfolio["M"][kept], cash[kept])
    r3_b = metric(portfolio["B"][kept], cash[kept])
    r3 = {
        "crises": episodes,
        "selected": chosen,
        "remaining_n": int(kept.size),
        "C1": r3_c,
        "B": r3_b,
        "annualized_diff": r3_c["annualized"] - r3_b["annualized"],
        "threshold": -0.005,
    }
    r3["pass"] = bool(r3["annualized_diff"] >= -0.005)

    d1 = bool(full["annualized_diff"] >= 0.005)
    d2 = bool(full["mdd_diff"] >= 0.0)
    d3 = bool(full["annualized_vs_V"] >= 0.005)
    first_pass = bool(first["annualized_diff"] >= 0.0 and first["mdd_diff"] >= -0.03)
    second_pass = bool(second["annualized_diff"] >= 0.0 and second["mdd_diff"] >= -0.03)
    live_pass = bool(live["annualized_diff"] >= 0.0 and live["mdd_diff"] >= -0.03)
    recent_pass = bool(recent["annualized_diff"] >= -0.01 and recent["mdd_diff"] >= -0.03)
    c1_r6 = bootstrap(portfolio["M"] - portfolio["B"])
    x = 4 if len(eligible) == 5 else 3
    successes = sum(region["windows"]["full"]["D1"] for region in regions.values())
    n = len(eligible)
    c2_r6 = {
        "successes_D1": int(successes),
        "n_regions": n,
        "p": float(sum(math.comb(n, value) for value in range(successes, n + 1)) / 2.0 ** n),
        "p_formula": "P[Binomial(n, 0.5) >= D1 成功数]",
    }
    adjusted = holm({"C1": c1_r6["p"], "C2": c2_r6["p"]})
    c1_r6["p_holm"] = adjusted["C1"]
    c1_r6["pass"] = bool(adjusted["C1"] <= 0.10)
    c2_r6["p_holm"] = adjusted["C2"]
    c2_r6["pass"] = bool(adjusted["C2"] <= 0.10)

    c1_gates = {
        "D1": {"value": full["annualized_diff"], "threshold": 0.005, "pass": d1},
        "D2": {"value": full["mdd_diff"], "threshold": 0.0, "pass": d2},
        "D3": {"value": full["annualized_vs_V"], "threshold": 0.005, "pass": d3},
        "R1": {"first_half": {"annualized_diff": first["annualized_diff"], "mdd_diff": first["mdd_diff"], "pass": first_pass},
               "second_half": {"annualized_diff": second["annualized_diff"], "mdd_diff": second["mdd_diff"], "pass": second_pass},
               "pass": bool(first_pass and second_pass)},
        "R2": {"annualized_diff": live["annualized_diff"], "mdd_diff": live["mdd_diff"], "pass": live_pass},
        "R3": r3,
        "R4": cost_c1,
        "R5": {"annualized_diff": recent["annualized_diff"], "mdd_diff": recent["mdd_diff"], "pass": recent_pass},
        "R6": c1_r6,
    }
    c1_main = bool(d1 and d2 and d3)
    c1_robust = {key: c1_gates[key]["pass"] for key in ("R1", "R2", "R3", "R4", "R5", "R6")}

    counts = {
        "main": sum(region["main_pass"] for region in regions.values()),
        "first_half": sum(region["windows"]["first_half"]["half_robust_pass"] for region in regions.values()),
        "second_half": sum(region["windows"]["second_half"]["half_robust_pass"] for region in regions.values()),
        "live_2010": sum(region["windows"]["live_2010"]["half_robust_pass"] for region in regions.values()),
        "cost_r4": sum(region["cost_r4"]["pass"] for region in regions.values()),
        "recent_2015": sum(region["windows"]["recent_2015"]["recent_robust_pass"] for region in regions.values()),
    }
    counts = {key: int(value) for key, value in counts.items()}
    c2_gates = {
        "main": {"count": counts["main"], "threshold": x, "pass": bool(counts["main"] >= x)},
        "R1": {"first_half_count": counts["first_half"], "second_half_count": counts["second_half"],
               "threshold_each": x - 1, "pass": bool(counts["first_half"] >= x - 1 and counts["second_half"] >= x - 1)},
        "R2": {"count": counts["live_2010"], "threshold": x, "pass": bool(counts["live_2010"] >= x)},
        "R4": {"count": counts["cost_r4"], "threshold": x - 1, "pass": bool(counts["cost_r4"] >= x - 1)},
        "R5": {"count": counts["recent_2015"], "threshold": x - 1, "pass": bool(counts["recent_2015"] >= x - 1)},
        "R6": c2_r6,
    }
    c2_main = c2_gates["main"]["pass"]
    c2_robust = {key: c2_gates[key]["pass"] for key in ("R1", "R2", "R4", "R5", "R6")}

    e1_array = np.mean(np.vstack([0.5 * arrays[key]["M"] + 0.5 * quality[key] for key in eligible]), axis=0)
    e1 = compare({"E1": e1_array, "B": portfolio["B"]}, cash, idx("full"), "E1", "B")
    e1["leakage"] = "部分泄露：B-7 已用过海外盈利因子"
    e1["quality_fee"] = 0.0
    e2 = {}
    for group in manifest["report_items"]:
        key = group["key"]
        m = net_returns(levels[f"{key}.min_vol"], 0.002 / 12.0)
        h = net_returns(levels[f"{key}.parent"], 0.0007 / 12.0)
        item = compare({"M": m, "B": 0.8 * h + 0.2 * cash, "H": h}, cash, idx("full"))
        item["name"] = group["name"]
        e2[key] = item

    yearly = []
    for year in range(2002, 2027):
        selected = np.flatnonzero(np.char.startswith(MONTHS.astype(str), str(year)))
        c = metric(portfolio["M"][selected], cash[selected])
        h = metric(portfolio["H"][selected], cash[selected])
        yearly.append({"year": year, "n": int(selected.size), "C1_return": c["total_return"],
                       "H_return": h["total_return"], "difference": c["total_return"] - h["total_return"]})
    crisis_years = {}
    for year in (2008, 2020, 2022):
        selected = np.flatnonzero(np.char.startswith(MONTHS.astype(str), str(year)))
        c = metric(portfolio["M"][selected], cash[selected])
        h = metric(portfolio["H"][selected], cash[selected])
        crisis_years[str(year)] = {"C1": c, "H": h, "mdd_diff": c["mdd"] - h["mdd"],
                                   "return_diff": c["total_return"] - h["total_return"]}

    c1_grade = grade(c1_main, c1_robust)
    c2_grade = grade(c2_main, c2_robust)
    result = {
        "study": "L-129",
        "spec_commit": manifest["spec_commit"],
        "input_manifest_sha256": manifest_sha,
        "method": {
            "base_month": "2001-12",
            "return_first": "2002-01",
            "return_last": "2026-10",
            "n_returns": int(MONTHS.size),
            "min_vol_annual_fee": 0.002,
            "parent_annual_fee": 0.0007,
            "extra_cost_annual": 0.003,
            "sd_ddof": 1,
            "bootstrap": "循环平稳块；每位置以 1/12 概率另起随机块，否则顺序延续；首点随机；p 加一修正",
            "mdd_sign": "负值；MDD 差 = 候选 MDD − 对照 MDD，越大越浅",
        },
        "quality_gate": manifest["quality_gate"],
        "regions": regions,
        "C1": {"windows": c1_windows, "cost_r4": cost_c1, "gates": c1_gates,
               "main_pass": c1_main, "robustness": c1_robust, "verdict": c1_grade},
        "C2": {"X": x, "counts": counts, "gates": c2_gates, "main_pass": c2_main,
               "robustness": c2_robust, "verdict": c2_grade},
        "inference": {"raw_p": {"C1": c1_r6["p"], "C2": c2_r6["p"]}, "holm_p": adjusted,
                      "both_pass": bool(c1_r6["pass"] and c2_r6["pass"])},
        "user_goal": {
            "C1_annualized": full["M"]["annualized"], "H_annualized": full["H"]["annualized"],
            "annualized_diff": full["annualized_vs_H"], "C1_mdd": full["M"]["mdd"],
            "H_mdd": full["H"]["mdd"], "mdd_diff": full["mdd_vs_H"],
            "annualized_not_lower": bool(full["annualized_vs_H"] >= 0.0),
            "mdd_shallower": bool(full["mdd_vs_H"] > 0.0),
        },
        "explorations": {
            "E1": e1,
            "E2": e2,
            "E3": {"yearly_C1_minus_H": yearly, "calendar_year_crises": crisis_years,
                   "note": "危机段按各日历年月初净值 1 起算；2026 逐年项仅 1–10 月"},
        },
        "conclusions": {"C1": c1_grade, "C2": c2_grade, "us_forward_prereg_created": False,
                        "us_forward_reason": "C1 未判历史通过" if c1_grade != "历史通过" else "需另写美国前推预注册"},
        "clarifications": ["CLARIFY-1.md"],
    }
    result["user_goal"]["both"] = bool(result["user_goal"]["annualized_not_lower"] and result["user_goal"]["mdd_shallower"])
    return result


def recursive_compare(expected, actual, path="root", stats=None):
    if stats is None:
        stats = {"scalar_values_compared": 0, "numeric_values_compared": 0,
                 "max_absolute_error": 0.0, "mismatches": []}
    if isinstance(expected, dict) and isinstance(actual, dict):
        if set(expected) != set(actual):
            stats["mismatches"].append(f"{path}: 键集合不同 expected-only={set(expected)-set(actual)} actual-only={set(actual)-set(expected)}")
        for key in sorted(set(expected) & set(actual)):
            recursive_compare(expected[key], actual[key], f"{path}.{key}", stats)
    elif isinstance(expected, list) and isinstance(actual, list):
        if len(expected) != len(actual):
            stats["mismatches"].append(f"{path}: 列表长度不同")
        for position, (left, right) in enumerate(zip(expected, actual)):
            recursive_compare(left, right, f"{path}[{position}]", stats)
    else:
        stats["scalar_values_compared"] += 1
        numeric = (isinstance(expected, (int, float)) and not isinstance(expected, bool)
                   and isinstance(actual, (int, float)) and not isinstance(actual, bool))
        if numeric:
            error = abs(float(expected) - float(actual))
            stats["numeric_values_compared"] += 1
            stats["max_absolute_error"] = max(stats["max_absolute_error"], error)
            if not math.isfinite(error) or error >= TOLERANCE:
                stats["mismatches"].append(f"{path}: {expected} != {actual}，误差 {error}")
        elif expected != actual:
            stats["mismatches"].append(f"{path}: {expected!r} != {actual!r}")
    return stats


def main():
    original = json.loads((HERE / "results.json").read_text(encoding="utf-8"))
    expected = {key: value for key, value in original.items() if key != "replication"}
    actual = independent_result()
    checked = recursive_compare(expected, actual)
    checked.update({
        "implementation": "NumPy 独立重写收益、组合、危机段、门槛、自助法与 Holm；未导入 run.py",
        "tolerance": TOLERANCE,
        "passed": not checked["mismatches"],
    })
    if checked["mismatches"]:
        (HERE / "replication-mismatch.json").write_text(json.dumps(checked, ensure_ascii=False, indent=2) + "\n",
                                                        encoding="utf-8")
        raise AssertionError(checked["mismatches"][:20])
    original["replication"] = checked
    (HERE / "results.json").write_text(json.dumps(original, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(checked, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
