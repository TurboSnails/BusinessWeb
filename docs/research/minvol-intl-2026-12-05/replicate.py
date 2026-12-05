"""L-127 第二实现：NumPy 独立核对取消态结果，不导入 run.py，不计算收益。"""
import csv
import hashlib
import json
import math
import pathlib

import numpy as np

HERE = pathlib.Path(__file__).resolve().parent
CACHE = HERE.parents[2] / ".local" / "minvol-intl"
TOLERANCE = 1e-9


def expected_months():
    numbers = np.arange(2000 * 12 + 11, 2026 * 12 + 10)
    return [f"{int(number) // 12:04d}-{int(number) % 12 + 1:02d}" for number in numbers]


def repeated_run(array):
    if array.size == 0:
        return 0
    best = 1
    current = 1
    for index in range(1, array.size):
        current = current + 1 if array[index] == array[index - 1] else 1
        best = max(best, current)
    return best


def inspect(series):
    path = CACHE / series["file"]
    raw = path.read_bytes()
    digest = hashlib.sha256(raw).hexdigest()
    if digest != series["sha256"]:
        raise AssertionError(f"SHA-256 不一致：{path.name}")
    observations = json.loads(raw).get("indexes", {}).get("INDEX_LEVELS", [])
    labels = np.array([str(row["calc_date"])[:6] for row in observations])
    values = np.array([float(row["level_eod"]) for row in observations], dtype=np.float64)
    lookup = {f"{label[:4]}-{label[4:6]}": value for label, value in zip(labels, values)}
    absent = [month for month in expected_months() if month not in lookup]
    failures = []
    if len(absent) > 3:
        failures.append("missing_months_gt_3")
    if np.any(values <= 0):
        failures.append("nonpositive_level")
    longest = repeated_run(values)
    if longest > 2:
        failures.append("identical_levels_gt_2_months")
    ordered = sorted(lookup)
    return {
        "code": series["code"],
        "sha256": digest,
        "n": int(values.size),
        "first": ordered[0] if ordered else None,
        "last": ordered[-1] if ordered else None,
        "missing_months": len(absent),
        "nonpositive": int(np.count_nonzero(values <= 0)),
        "max_identical_run_months": longest,
        "failures": failures,
    }


def inspect_cash(manifest):
    raw = (CACHE / manifest["fred"]["file"]).read_bytes()
    digest = hashlib.sha256(raw).hexdigest()
    assert digest == manifest["fred"]["sha256"]
    rows = list(csv.reader(raw.decode("utf-8-sig").splitlines()))
    cash = {}
    for row in rows[1:]:
        try:
            cash[row[0][:7]] = np.float64(row[1])
        except ValueError:
            continue
    required = expected_months()[:-1]
    return {
        "sha256": digest,
        "n": len(cash),
        "first": min(cash),
        "last": max(cash),
        "missing_required_months": [month for month in required if month not in cash],
    }


def independent_result(manifest):
    checked = {}
    for role in ("candidate_regions", "report_items"):
        for group in manifest[role]:
            for kind, series in group["series"].items():
                checked[f"{role}.{group['key']}.{kind}"] = inspect(series)
    accepted = []
    rejected = []
    for region in manifest["candidate_regions"]:
        failures = {}
        for kind in ("min_vol", "parent"):
            item = checked[f"candidate_regions.{region['key']}.{kind}"]
            if item["failures"]:
                failures[kind] = item["failures"]
        if failures:
            rejected.append({"key": region["key"], "name": region["name"], "series_failures": failures})
        else:
            accepted.append(region["key"])
    gate = {
        "minimum_regions": 4,
        "eligible_regions": accepted,
        "eligible_count": len(accepted),
        "excluded_regions": rejected,
        "cancelled": len(accepted) < 4,
    }
    assert gate["cancelled"]
    return {
        "study": "L-127",
        "spec_commit": manifest["spec_commit"],
        "status": "cancelled",
        "returns_calculated": False,
        "cancellation_reason": "仅 1 个候选区域通过数据质量门槛，少于 SPEC 要求的 4 个；不得计算任何收益。",
        "series_quality": checked,
        "fred": inspect_cash(manifest),
        "quality_gate": gate,
        "performance": None,
        "conclusions": {"C1": "not_tested_research_cancelled", "C2": "not_tested_research_cancelled"},
        "explorations": {key: "not_calculated_research_cancelled" for key in ("E1", "E2", "E3")},
        "clarifications": ["CLARIFY-1.md"],
    }


def compare(expected, actual, path="root", stats=None):
    if stats is None:
        stats = {"scalar_values_compared": 0, "numeric_values_compared": 0,
                 "max_absolute_error": 0.0, "mismatches": []}
    if isinstance(expected, dict) and isinstance(actual, dict):
        if set(expected) != set(actual):
            stats["mismatches"].append(f"{path}: 键集合不同")
        for key in sorted(set(expected) & set(actual)):
            compare(expected[key], actual[key], f"{path}.{key}", stats)
    elif isinstance(expected, list) and isinstance(actual, list):
        if len(expected) != len(actual):
            stats["mismatches"].append(f"{path}: 列表长度不同")
        for index, (left, right) in enumerate(zip(expected, actual)):
            compare(left, right, f"{path}[{index}]", stats)
    else:
        stats["scalar_values_compared"] += 1
        if isinstance(expected, (int, float)) and not isinstance(expected, bool) and isinstance(actual, (int, float)) and not isinstance(actual, bool):
            error = abs(float(expected) - float(actual))
            if not math.isfinite(error) or error >= TOLERANCE:
                stats["mismatches"].append(f"{path}: 数值误差 {error}")
            stats["numeric_values_compared"] += 1
            stats["max_absolute_error"] = max(stats["max_absolute_error"], error)
        elif expected != actual:
            stats["mismatches"].append(f"{path}: 值不同")
    return stats


def main():
    manifest = json.loads((HERE / "inputs-manifest.json").read_text(encoding="utf-8"))
    original = json.loads((HERE / "results.json").read_text(encoding="utf-8"))
    expected = {key: value for key, value in original.items() if key != "replication"}
    actual = independent_result(manifest)
    stats = compare(expected, actual)
    stats.update({
        "implementation": "独立 NumPy 原始点位与质量门槛复算；未导入 run.py",
        "tolerance": TOLERANCE,
        "passed": not stats["mismatches"],
        "returns_calculated": False,
    })
    if stats["mismatches"]:
        raise AssertionError(stats["mismatches"])
    original["replication"] = stats
    (HERE / "results.json").write_text(json.dumps(original, ensure_ascii=False, indent=2) + "\n",
                                        encoding="utf-8")
    print(json.dumps(stats, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
