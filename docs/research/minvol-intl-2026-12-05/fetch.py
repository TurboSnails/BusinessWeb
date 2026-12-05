"""L-127：只下载月末点位并执行 SPEC 第 2 节质量检查，不计算收益。"""
import csv
import hashlib
import io
import json
import pathlib
import time
import urllib.request

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[2]
CACHE = ROOT / ".local" / "minvol-intl"
UA = {"User-Agent": "Mozilla/5.0 (research script)"}
START_DATE = "20001201"
END_DATE = "20261031"
SPEC_COMMIT = "127a6947b4eb14ef2b2a0296aac7f0ae9287e122"

CANDIDATES = [
    {"key": "europe", "name": "欧洲", "min_vol": "700361", "parent": "990500", "quality": "702790"},
    {"key": "japan", "name": "日本", "min_vol": "704139", "parent": "939200", "quality": "145817"},
    {"key": "pacific_ex_japan", "name": "太平洋（除日本）", "min_vol": "712863", "parent": "991400", "quality": "712423"},
    {"key": "canada", "name": "加拿大", "min_vol": "702326", "parent": "912400", "quality": "145816"},
    {"key": "emerging_markets", "name": "新兴市场", "min_vol": "700333", "parent": "891800", "quality": "702788"},
]
REPORTS = [
    {"key": "eafe", "name": "EAFE", "min_vol": "700332", "parent": "990300"},
    {"key": "world_ex_usa", "name": "World ex USA", "min_vol": "701713", "parent": "991000"},
]
SERIES_NAMES = {"min_vol": "MSCI Minimum Volatility", "parent": "MSCI Standard", "quality": "MSCI Quality"}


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


def month_range(start="2000-12", end="2026-10"):
    year, month = map(int, start.split("-"))
    end_year, end_month = map(int, end.split("-"))
    result = []
    while (year, month) <= (end_year, end_month):
        result.append(f"{year:04d}-{month:02d}")
        month += 1
        if month == 13:
            year += 1
            month = 1
    return result


def msci_url(code):
    return (
        "https://app2.msci.com/products/service/index/indexmaster/getLevelDataForGraph?"
        f"currency_symbol=USD&index_variant=GRTR&start_date={START_DATE}&end_date={END_DATE}"
        f"&data_frequency=END_OF_MONTH&index_codes={code}"
    )


def parse_levels(raw):
    payload = json.loads(raw)
    rows = payload.get("indexes", {}).get("INDEX_LEVELS", [])
    levels = {}
    for row in rows:
        date = str(row["calc_date"])
        month = f"{date[:4]}-{date[4:6]}"
        if month in levels:
            raise ValueError(f"同月重复点位：{month}")
        levels[month] = float(row["level_eod"])
    return dict(sorted(levels.items()))


def max_identical_run(values):
    maximum = 0
    current = 0
    previous = None
    for value in values:
        current = current + 1 if value == previous else 1
        maximum = max(maximum, current)
        previous = value
    return maximum


def level_quality(levels):
    expected = month_range()
    missing = [month for month in expected if month not in levels]
    values = list(levels.values())
    longest_run = max_identical_run(values)
    failures = []
    if len(missing) > 3:
        failures.append("missing_months_gt_3")
    if any(value <= 0 for value in values):
        failures.append("nonpositive_level")
    if longest_run > 2:
        failures.append("identical_levels_gt_2_months")
    return {
        "n": len(levels),
        "expected_n": len(expected),
        "first": next(iter(levels), None),
        "last": next(reversed(levels), None),
        "missing_months": len(missing),
        "missing_month_list": missing,
        "nonpositive": sum(value <= 0 for value in values),
        "max_identical_run_months": longest_run,
        "failures": failures,
        "passes": not failures,
    }


def fetch_series(group, kind, code):
    url = msci_url(code)
    raw = get(url)
    filename = f"{group}_{kind}_USD_GRTR.json"
    (CACHE / filename).write_bytes(raw)
    result = {
        "name": SERIES_NAMES[kind],
        "code": code,
        "currency": "USD",
        "variant": "GRTR",
        "frequency": "END_OF_MONTH",
        "url": url,
        "profile_url": f"https://www.msci.com/indexes/index/{code}",
        "file": filename,
        "sha256": hashlib.sha256(raw).hexdigest(),
    }
    result.update(level_quality(parse_levels(raw)))
    return result


def fetch_fred():
    url = "https://fred.stlouisfed.org/graph/fredgraph.csv?id=TB3MS"
    raw = get(url)
    filename = "TB3MS.csv"
    (CACHE / filename).write_bytes(raw)
    rows = list(csv.reader(io.StringIO(raw.decode("utf-8-sig"))))
    observations = {}
    for date, value in rows[1:]:
        try:
            observations[date[:7]] = float(value)
        except ValueError:
            continue
    required = month_range("2000-12", "2026-09")
    return {
        "series": "TB3MS",
        "url": url,
        "file": filename,
        "sha256": hashlib.sha256(raw).hexdigest(),
        "n": len(observations),
        "first": min(observations),
        "last": max(observations),
        "required_lag_window": {"first": required[0], "last": required[-1], "expected_n": len(required)},
        "missing_required_months": [month for month in required if month not in observations],
    }


def main():
    CACHE.mkdir(parents=True, exist_ok=True)
    manifest = {
        "study": "L-127",
        "spec_commit": SPEC_COMMIT,
        "fetched_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "scope": "仅取数与 SPEC 第 2 节质量检查；未计算任何收益",
        "no_returns_calculated": True,
        "requested_window": {"first": "2000-12", "last": "2026-10", "expected_n": 311},
        "candidate_regions": [],
        "report_items": [],
    }
    for role, groups in (("candidate_regions", CANDIDATES), ("report_items", REPORTS)):
        for group in groups:
            row = {"key": group["key"], "name": group["name"], "series": {}}
            kinds = ("min_vol", "parent", "quality") if role == "candidate_regions" else ("min_vol", "parent")
            for kind in kinds:
                row["series"][kind] = fetch_series(group["key"], kind, group[kind])
                print(group["key"], kind, group[kind], row["series"][kind]["n"],
                      row["series"][kind]["first"], row["series"][kind]["last"],
                      row["series"][kind]["passes"], flush=True)
                time.sleep(0.3)
            manifest[role].append(row)
    manifest["fred"] = fetch_fred()
    eligible = []
    excluded = []
    for region in manifest["candidate_regions"]:
        failures = {
            kind: series["failures"]
            for kind, series in region["series"].items()
            if kind in ("min_vol", "parent") and not series["passes"]
        }
        if failures:
            excluded.append({"key": region["key"], "name": region["name"], "series_failures": failures})
        else:
            eligible.append(region["key"])
    manifest["quality_gate"] = {
        "minimum_regions": 4,
        "eligible_regions": eligible,
        "eligible_count": len(eligible),
        "excluded_regions": excluded,
        "cancelled": len(eligible) < 4,
        "rule": "最小波动与母指数均须缺月不超过 3、点位均为正、连续相同点位不超过 2 个月；合格区域少于 4 个则取消且不计算收益。",
    }
    (HERE / "inputs-manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print(json.dumps(manifest["quality_gate"], ensure_ascii=False, indent=2))
    print(json.dumps(manifest["fred"], ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
