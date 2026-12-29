"""L-392. Offline replay. BIS narrow real effective exchange rates and L-388 returns."""
import csv
import importlib.util
import json
import math
import random
from hashlib import sha256
from pathlib import Path
from statistics import fmean

from extract_bis import CODES

HERE = Path(__file__).resolve().parent
# Reuse frozen L-388 accounting without modifying it or any shared files.
SPEC = importlib.util.spec_from_file_location("l388", HERE.parent / "long-term-2026-12-29/run.py")
core = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(core)
COUNTRIES, MONTHS = core.COUNTRIES, core.MONTHS
KEYS = ("B", "U", "E1", "E2")
PERIODS = [(1981, 2025), (1981, 2002), (2003, 2025), (2022, 2025)]


def inputs():
    usd, rf, hashes = core.read_panel()
    root = HERE.parent / "defensive-trend-2026-11-26/inputs/processed"
    local = []
    for country in COUNTRIES[:-1]:
        with (root / (country + ".csv")).open() as f:
            rows = [r for r in csv.DictReader(f) if MONTHS[0] <= r["month"] <= MONTHS[-1]]
        if [r["month"] for r in rows] != MONTHS:
            raise ValueError(country)
        local.append([float(r["equity_local_kf"]) for r in rows])
    local.append([r[-1] for r in usd])
    if any(not math.isfinite(x) or x <= -1 for values in local for x in values):
        raise ValueError("Invalid local return")
    path = HERE / "bis-reer.csv"
    hashes[str(path.relative_to(HERE.parent))] = sha256(path.read_bytes()).hexdigest()
    with path.open() as f:
        records = list(csv.DictReader(f))
    if [r["month"] for r in records] != [m for m in MONTHS if "1979-10" <= m <= "2025-04"]:
        raise ValueError("Incomplete REER coverage")
    index = {r["month"]: tuple(float(r[c]) for c in CODES) for r in records}
    if any(not math.isfinite(x) or x <= 0 for values in index.values() for x in values):
        raise ValueError("Invalid REER level")
    return usd, list(zip(*local)), rf, index, hashes


def decision(i, local, index):
    # January first holding month -> prior October signal and prior December execution.
    end = i - 3
    old, new = index[MONTHS[end-12]], index[MONTHS[end]]
    change = [b/a - 1 for a, b in zip(old, new)]
    strength = [core.compound(col) for col in zip(*local[end-11:end+1])]
    weak = sorted(range(14), key=lambda j: (change[j], COUNTRIES[j]))
    confirmed = sorted(weak[:7], key=lambda j: (-strength[j], COUNTRIES[j]))
    targets = dict(B=(1/14,) * 14, U=core.ZERO[:-1] + (1.0,),
                   E1=tuple(0.2 if j in weak[:5] else 0.0 for j in range(14)),
                   E2=tuple(0.2 if j in confirmed[:5] else 0.0 for j in range(14)))
    return targets, change, strength


def simulate(usd, local, rf, index, fee):
    positions = dict.fromkeys(KEYS, core.ZERO)
    nav = dict.fromkeys(KEYS, 1.0)
    rows, signals = [], []
    for i in range(MONTHS.index("1981-01"), len(MONTHS)):
        targets = {}
        if MONTHS[i].endswith(("-01", "-07")):
            targets, change, strength = decision(i, local, index)
            for j, name in enumerate(COUNTRIES):
                signals.append(dict(start=MONTHS[i], old=MONTHS[i-15], signal=MONTHS[i-3],
                                    trade=MONTHS[i-1], country=name, code=CODES[j],
                                    reer12=change[j], local12=strength[j],
                                    E1=targets["E1"][j], E2=targets["E2"][j]))
        row = dict(month=MONTHS[i], rf=rf[i])
        for k in KEYS:
            ret, positions[k], traded = core.step(positions[k], targets.get(k), usd[i], fee)
            nav[k] *= 1 + ret
            row.update({k: ret, k + "_nav": nav[k], k + "_traded": traded})
        rows.append(row)
    return rows, signals


def attribution(usd, local, signals):
    """Ex post decomposition, excluding fees, on frozen half-year target weights."""
    result = []
    for offset in range(0, len(signals), 14):
        group = signals[offset:offset+14]
        i = MONTHS.index(group[0]["start"])
        weights = dict(B=(1/14,) * 14, U=core.ZERO[:-1] + (1.0,),
                       E1=[r["E1"] for r in group], E2=[r["E2"] for r in group])
        row = dict(start=MONTHS[i])
        for tag, table in (("_usd", usd), ("_local", local)):
            changes = [core.compound(col) for col in zip(*table[i:i+6])]
            for k in KEYS:
                row[k+tag] = sum(w*r for w, r in zip(weights[k], changes))
        for k in KEYS:
            row[k+"_fx"] = row[k+"_usd"] - row[k+"_local"]
        result.append(row)
    return result


def diagnostics(rows, halves, key, base="B"):
    years = core.annual(rows)
    n = len(years)
    diffs = [math.log1p(y[key]) - math.log1p(y[base]) for y in years]
    best = max(range(n), key=diffs.__getitem__)

    def delta(ids):
        def growth(k):
            return math.prod(1 + years[i][k] for i in ids) ** (1 / len(ids))
        return growth(key) - growth(base)

    rng = random.Random(392)
    draws = []
    for _ in range(10000):
        starts = [rng.randrange(n) for _ in range(n // 3)]
        draws.append(delta([(s+j) % n for s in starts for j in range(3)]))
    draws.sort()
    windows = [rows[i:i+60] for i in range(len(rows) - 59)]
    wins = sum(core.compound(r[key] for r in w) > core.compound(r[base] for r in w)
               for w in windows)
    effects = {tag: fmean(h[key+"_"+tag] - h[base+"_"+tag] for h in halves)
               for tag in ("usd", "local", "fx")}
    return dict(rolling60_wins=wins, rolling60_n=len(windows), best_year=years[best]["year"],
                ex_best_delta=delta([i for i in range(n) if i != best]),
                interval=[draws[249], draws[9749]], half_year_gross_difference=effects)


def summary(rows):
    result = {}
    for start, end in PERIODS:
        sample = [r for r in rows if start <= int(r["month"][:4]) <= end]
        stats = {k: core.metrics(sample, k) for k in KEYS}
        for m in stats.values():
            m["delta"] = m["cagr"] - stats["B"]["cagr"]
            m["score"] = m["delta"] + stats["B"]["mdd"] - m["mdd"]
        result[f"{start}-{end}"] = stats
    return result


def main():
    usd, local, rf, index, hashes = inputs()
    rows, signals = simulate(usd, local, rf, index, 0.001)
    stress, _ = simulate(usd, local, rf, index, 0.003)
    halves = attribution(usd, local, signals)
    for name, data in (("monthly", rows), ("annual", core.annual(rows)),
                       ("signals", signals), ("attribution", halves)):
        core.write_csv(HERE / (name + ".csv"), data)
    checks = {k: diagnostics(rows, halves, k) for k in ("E1", "E2")}
    checks["E2_vs_E1"] = diagnostics(rows, halves, "E2", "E1")
    report = dict(source="BIS, monthly real narrow effective exchange rates, WS_EER M.R.N",
                  sha256=hashes, main=summary(rows), stress=summary(stress), diagnostics=checks)
    (HERE / "summary.json").write_text(json.dumps(report, indent=2) + "\n")


if __name__ == "__main__":
    main()
