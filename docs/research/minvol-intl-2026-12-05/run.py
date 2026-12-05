"""L-127 第一实现：执行质量门槛；SPEC 触发取消时禁止计算收益。"""
import csv
import hashlib
import json
import pathlib

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[2]
CACHE = ROOT / ".local" / "minvol-intl"


def months(start, end):
    start_year, start_month = map(int, start.split("-"))
    end_year, end_month = map(int, end.split("-"))
    current = start_year * 12 + start_month - 1
    last = end_year * 12 + end_month - 1
    return [f"{value // 12:04d}-{value % 12 + 1:02d}" for value in range(current, last + 1)]


def longest_identical_run(values):
    runs = []
    run = 1
    for previous, current in zip(values, values[1:]):
        run = run + 1 if current == previous else 1
        runs.append(run)
    return max([1] + runs)


def check_levels(series):
    raw = (CACHE / series["file"]).read_bytes()
    assert hashlib.sha256(raw).hexdigest() == series["sha256"]
    rows = json.loads(raw).get("indexes", {}).get("INDEX_LEVELS", [])
    levels = {f"{str(row['calc_date'])[:4]}-{str(row['calc_date'])[4:6]}": float(row["level_eod"])
              for row in rows}
    expected = months("2000-12", "2026-10")
    missing = [month for month in expected if month not in levels]
    values = list(levels.values())
    repeated = longest_identical_run(values)
    failures = []
    if len(missing) > 3:
        failures.append("missing_months_gt_3")
    if any(value <= 0 for value in values):
        failures.append("nonpositive_level")
    if repeated > 2:
        failures.append("identical_levels_gt_2_months")
    return {
        "code": series["code"],
        "sha256": series["sha256"],
        "n": len(levels),
        "first": min(levels) if levels else None,
        "last": max(levels) if levels else None,
        "missing_months": len(missing),
        "nonpositive": sum(value <= 0 for value in values),
        "max_identical_run_months": repeated,
        "failures": failures,
    }


def check_fred(manifest):
    raw = (CACHE / manifest["fred"]["file"]).read_bytes()
    assert hashlib.sha256(raw).hexdigest() == manifest["fred"]["sha256"]
    observations = {}
    for row in list(csv.reader(raw.decode("utf-8-sig").splitlines()))[1:]:
        try:
            observations[row[0][:7]] = float(row[1])
        except ValueError:
            pass
    required = months("2000-12", "2026-09")
    return {
        "sha256": manifest["fred"]["sha256"],
        "n": len(observations),
        "first": min(observations),
        "last": max(observations),
        "missing_required_months": [month for month in required if month not in observations],
    }


def main():
    manifest = json.loads((HERE / "inputs-manifest.json").read_text(encoding="utf-8"))
    quality = {}
    for role in ("candidate_regions", "report_items"):
        for group in manifest[role]:
            for kind, series in group["series"].items():
                key = f"{role}.{group['key']}.{kind}"
                quality[key] = check_levels(series)
                for field in ("n", "first", "last", "missing_months", "nonpositive",
                              "max_identical_run_months", "failures"):
                    assert quality[key][field] == series[field], (key, field)
    eligible = []
    excluded = []
    for region in manifest["candidate_regions"]:
        failures = {}
        for kind in ("min_vol", "parent"):
            checked = quality[f"candidate_regions.{region['key']}.{kind}"]
            if checked["failures"]:
                failures[kind] = checked["failures"]
        if failures:
            excluded.append({"key": region["key"], "name": region["name"], "series_failures": failures})
        else:
            eligible.append(region["key"])
    gate = {
        "minimum_regions": 4,
        "eligible_regions": eligible,
        "eligible_count": len(eligible),
        "excluded_regions": excluded,
        "cancelled": len(eligible) < 4,
    }
    assert gate == {key: value for key, value in manifest["quality_gate"].items() if key != "rule"}
    if not gate["cancelled"]:
        raise RuntimeError("质量门槛未触发取消；本取消态实现不得用于计算收益")
    results = {
        "study": "L-127",
        "spec_commit": manifest["spec_commit"],
        "status": "cancelled",
        "returns_calculated": False,
        "cancellation_reason": "仅 1 个候选区域通过数据质量门槛，少于 SPEC 要求的 4 个；不得计算任何收益。",
        "series_quality": quality,
        "fred": check_fred(manifest),
        "quality_gate": gate,
        "performance": None,
        "conclusions": {"C1": "not_tested_research_cancelled", "C2": "not_tested_research_cancelled"},
        "explorations": {key: "not_calculated_research_cancelled" for key in ("E1", "E2", "E3")},
        "clarifications": ["CLARIFY-1.md"],
        "replication": None,
    }
    (HERE / "results.json").write_text(json.dumps(results, ensure_ascii=False, indent=2) + "\n",
                                        encoding="utf-8")
    print(json.dumps({"status": results["status"], "quality_gate": gate,
                      "returns_calculated": False}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
