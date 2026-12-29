"""L-395. Registered seven-market transfer. Write only summaries and target weights."""
import argparse
import csv
import importlib.util
import json
import math
import random
from pathlib import Path
from statistics import fmean

from inputs import HERE, COUNTRIES, MONTHS, read_panel

spec = importlib.util.spec_from_file_location("l388", HERE.parent / "long-term-2026-12-29/run.py")
core = importlib.util.module_from_spec(spec)
spec.loader.exec_module(core)
PERIODS = [("1992-07", "2025-12"), ("1992-07", "2008-12"),
           ("2009-01", "2025-12"), ("2022-01", "2025-12")]


def decision(i, index, local, e1_only):
    end = i - 3
    change = [b/a - 1 for a, b in zip(index[MONTHS[end-12]], index[MONTHS[end]])]
    weak = sorted(range(7), key=lambda j: (change[j], COUNTRIES[j]))
    target = dict(B=(1/7,) * 7, E1=tuple(0.2 if j in weak[:5] else 0 for j in range(7)))
    if not e1_only:
        history = [local[m] for m in MONTHS[end-11:end+1]]
        strength = [core.compound(col) for col in zip(*history)]
        confirmed = sorted(weak[:7], key=lambda j: (-strength[j], COUNTRIES[j]))
        target["E2"] = tuple(0.2 if j in confirmed[:5] else 0 for j in range(7))
    return target


def simulate(usd, local, rf, index, fee, e1_only=False):
    start = MONTHS.index("1991-01" if e1_only else "1992-07")
    keys = ("B", "E1") if e1_only else ("B", "E1", "E2")
    last = dict.fromkeys(keys, (0.0,) * 7)
    rows, decisions = [], []
    for i in range(start, len(MONTHS)):
        m = MONTHS[i]
        targets = {}
        if m.endswith(("-01", "-07")):
            targets = decision(i, index, local, e1_only)
            decisions.append(dict(start=m, signal=MONTHS[i-3], trade=MONTHS[i-1], weights=targets))
        row = dict(month=m, rf=rf[m])
        for k in keys:
            row[k], last[k], row[k+"_traded"] = core.step(last[k], targets.get(k), usd[m], fee)
        rows.append(row)
    return rows, decisions


def summary(rows, periods, keys):
    result = {}
    for start, end in periods:
        sample = [row for row in rows if start <= row["month"] <= end]
        stats = {k: core.metrics(sample, k) for k in keys}
        for s in stats.values():
            s["delta"] = s["cagr"] - stats["B"]["cagr"]
            s["score"] = s["delta"] + stats["B"]["mdd"] - s["mdd"]
        result[start + ":" + end] = stats
    return result


def attribution(decisions, usd, local, key):
    effects = {}
    for label, data in (("usd", usd), ("local", local)):
        differences = []
        for d in decisions:
            i = MONTHS.index(d["start"])
            weights = d["weights"]
            columns = zip(*(data[m] for m in MONTHS[i:i+6]))
            differences.append(sum((weights[key][j] - weights["B"][j])*core.compound(col)
                                   for j, col in enumerate(columns)))
        effects[label] = fmean(differences)
    effects["fx"] = effects["usd"] - effects["local"]
    return effects


def diagnostics(rows, decisions, usd, local, key):
    half = [{k: sum(math.log1p(r[k]) for r in rows[i:i+6]) for k in ("B", key)}
            for i in range(0, len(rows), 6)]
    n = len(half)
    best = max(range(n), key=lambda j: half[j][key] - half[j]["B"])

    def delta(ids):
        return (math.exp(2*fmean(half[i][key] for i in ids))
                - math.exp(2*fmean(half[i]["B"] for i in ids)))

    rng = random.Random(395)
    draws = []
    for _ in range(10000):
        starts = [rng.randrange(n) for _ in range(math.ceil(n/6))]
        draws.append(delta([(s+j) % n for s in starts for j in range(6)][:n]))
    draws.sort()
    windows = [rows[i:i+60] for i in range(len(rows)-59)]
    wins = sum(core.compound(r[key] for r in w) > core.compound(r["B"] for r in w)
               for w in windows)
    return dict(rolling60_wins=wins, rolling60_n=len(windows),
                best_half_start=decisions[best]["start"],
                ex_best_delta=delta([i for i in range(n) if i != best]),
                interval=[draws[249], draws[9749]],
                half_year_gross_difference=attribution(decisions, usd, local, key))


def study(panel):
    report = dict(source="BIS WS_EER M.R.N and Kenneth R. French country market portfolios",
                  sha256=panel[-1], extended={})
    for mode, fee in (("main", 0.001), ("stress", 0.003)):
        rows, decisions = simulate(*panel[:4], fee)
        report[mode] = summary(rows, PERIODS, ("B", "E1", "E2"))
        full, full_decisions = simulate(*panel[:4], fee, e1_only=True)
        report["extended"][mode] = summary(full, [("1991-01", "2025-12")], ("B", "E1"))
        if mode == "main":
            report["diagnostics"] = {k: diagnostics(rows, decisions, panel[0], panel[1], k)
                                     for k in ("E1", "E2")}
    return report, full_decisions[:3] + decisions


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--kf", type=Path, help="Private local archive of registered vintage")
    args = parser.parse_args()
    report, decisions = study(read_panel(args.kf))
    (HERE / "summary.json").write_text(json.dumps(report, indent=2) + "\n")
    with (HERE / "weights.csv").open("w", newline="") as f:
        writer = csv.writer(f, lineterminator="\n")
        writer.writerow(("start", "signal", "trade", "market", "E1", "E2"))
        for d in decisions:
            for j, country in enumerate(COUNTRIES):
                targets = d["weights"]
                writer.writerow((d["start"], d["signal"], d["trade"], country,
                                 targets["E1"][j], targets["E2"][j] if "E2" in targets else ""))


if __name__ == "__main__":
    main()
