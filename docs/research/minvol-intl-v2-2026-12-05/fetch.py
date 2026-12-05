"""L-129：核对并复用 L-127 原始缓存，只做新窗口质量检查，不计算收益。"""
import csv
import hashlib
import json
import pathlib
import time
import urllib.request

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[2]
CACHE = ROOT / ".local" / "minvol-intl"
L127_DIR = HERE.parent / "minvol-intl-2026-12-05"
L127_MANIFEST = L127_DIR / "inputs-manifest.json"
SPEC_COMMIT = "6cf1dbe6b79268ac1375d3032b57a6b143b5bce1"
UA = {"User-Agent": "Mozilla/5.0 (research script)"}


def months(start, end):
    year, month = map(int, start.split("-"))
    end_year, end_month = map(int, end.split("-"))
    value = year * 12 + month - 1
    last = end_year * 12 + end_month - 1
    return [f"{item // 12:04d}-{item % 12 + 1:02d}" for item in range(value, last + 1)]


def get(url, tries=4):
    for attempt in range(tries):
        try:
            request = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(request, timeout=60) as response:
                return response.read()
        except Exception:
            if attempt == tries - 1:
                raise
            time.sleep(2 + 3 * attempt)


def levels(raw):
    rows = json.loads(raw).get("indexes", {}).get("INDEX_LEVELS", [])
    result = {}
    for row in rows:
        date = str(row["calc_date"])
        month = f"{date[:4]}-{date[4:6]}"
        if month in result:
            raise ValueError(f"同月重复点位：{month}")
        result[month] = float(row["level_eod"])
    return dict(sorted(result.items()))


def longest_run(values):
    best = 0
    current = 0
    previous = None
    for value in values:
        current = current + 1 if value == previous else 1
        best = max(best, current)
        previous = value
    return best


def quality(observations):
    expected = months("2001-12", "2026-10")
    selected = {month: observations[month] for month in expected if month in observations}
    missing = [month for month in expected if month not in observations]
    values = list(selected.values())
    repeated = longest_run(values)
    failures = []
    if len(missing) > 3:
        failures.append("missing_months_gt_3")
    if any(value <= 0 for value in values):
        failures.append("nonpositive_level")
    if repeated > 2:
        failures.append("identical_levels_gt_2_months")
    return {
        "n": len(selected),
        "expected_n": len(expected),
        "first": next(iter(selected), None),
        "last": next(reversed(selected), None),
        "missing_months": len(missing),
        "missing_month_list": missing,
        "nonpositive": sum(value <= 0 for value in values),
        "max_identical_run_months": repeated,
        "failures": failures,
        "passes": not failures,
    }


def cached_or_fetch(series):
    path = CACHE / series["file"]
    raw = path.read_bytes() if path.exists() else b""
    digest = hashlib.sha256(raw).hexdigest()
    matches = digest == series["sha256"]
    reused = matches
    if not matches:
        raw = get(series["url"])
        path.write_bytes(raw)
        digest = hashlib.sha256(raw).hexdigest()
    observations = levels(raw)
    checked = quality(observations)
    result = {
        "name": series["name"],
        "code": series["code"],
        "currency": series["currency"],
        "variant": series["variant"],
        "frequency": series["frequency"],
        "url": series["url"],
        "profile_url": series["profile_url"],
        "file": series["file"],
        "sha256": digest,
        "raw_n": len(observations),
        "raw_first": next(iter(observations), None),
        "raw_last": next(reversed(observations), None),
        "cache_reused": reused,
        "l127_sha256_match": matches,
        "refetched": not reused,
    }
    result.update(checked)
    return result


def fred(series):
    path = CACHE / series["file"]
    raw = path.read_bytes() if path.exists() else b""
    digest = hashlib.sha256(raw).hexdigest()
    matches = digest == series["sha256"]
    reused = matches
    if not matches:
        raw = get(series["url"])
        path.write_bytes(raw)
        digest = hashlib.sha256(raw).hexdigest()
    observations = {}
    for row in list(csv.reader(raw.decode("utf-8-sig").splitlines()))[1:]:
        try:
            observations[row[0][:7]] = float(row[1])
        except ValueError:
            continue
    required = months("2001-12", "2026-09")
    return {
        "series": "TB3MS",
        "url": series["url"],
        "file": series["file"],
        "sha256": digest,
        "n": len(observations),
        "first": min(observations),
        "last": max(observations),
        "cache_reused": reused,
        "l127_sha256_match": matches,
        "refetched": not reused,
        "required_lag_window": {"first": required[0], "last": required[-1], "expected_n": len(required)},
        "missing_required_months": [month for month in required if month not in observations],
    }


def main():
    old_raw = L127_MANIFEST.read_bytes()
    old = json.loads(old_raw)
    new = {
        "study": "L-129",
        "spec_commit": SPEC_COMMIT,
        "created_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "scope": "核对 L-127 缓存 SHA-256 并执行新窗口质量检查；未计算收益",
        "no_returns_calculated": True,
        "source_l127_manifest": {
            "path": "docs/research/minvol-intl-2026-12-05/inputs-manifest.json",
            "sha256": hashlib.sha256(old_raw).hexdigest(),
        },
        "requested_window": {"first": "2001-12", "last": "2026-10", "expected_n": 299},
        "return_window": {"first": "2002-01", "last": "2026-10", "expected_n": 298},
        "candidate_regions": [],
        "report_items": [],
    }
    for role in ("candidate_regions", "report_items"):
        for group in old[role]:
            row = {"key": group["key"], "name": group["name"], "series": {}}
            for kind, series in group["series"].items():
                row["series"][kind] = cached_or_fetch(series)
                checked = row["series"][kind]
                print(group["key"], kind, checked["code"], checked["n"], checked["first"],
                      checked["last"], "cache_reused", checked["cache_reused"], flush=True)
            new[role].append(row)
    new["fred"] = fred(old["fred"])
    eligible = []
    excluded = []
    for region in new["candidate_regions"]:
        failures = {
            kind: series["failures"]
            for kind, series in region["series"].items()
            if kind in ("min_vol", "parent") and not series["passes"]
        }
        if failures:
            excluded.append({"key": region["key"], "name": region["name"], "series_failures": failures})
        else:
            eligible.append(region["key"])
    new["quality_gate"] = {
        "minimum_regions": 4,
        "eligible_regions": eligible,
        "eligible_count": len(eligible),
        "excluded_regions": excluded,
        "cancelled": len(eligible) < 4,
    }
    (HERE / "inputs-manifest.json").write_text(json.dumps(new, ensure_ascii=False, indent=2) + "\n",
                                                encoding="utf-8")
    print(json.dumps(new["quality_gate"], ensure_ascii=False, indent=2))
    print(json.dumps(new["fred"], ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
