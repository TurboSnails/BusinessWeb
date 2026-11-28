"""Compare L-053 published schema against the independent Python output."""
import argparse
from copy import deepcopy
from hashlib import sha256
import json
from math import isfinite, sqrt
from pathlib import Path
import re

HERE = Path(__file__).resolve().parent
STUDY = HERE.parent
ATOL = 1e-9
CANDIDATES = ("C1", "C2")
WINDOWS = ("W1a", "W1b")
COSTS = {"fee0.60": "fee", "tau0": "tau0", "tau10": "tau10"}
METADATA = {"meta.generatedAt", "meta.implementation"}
ABSENT = object()


def load(path):
    return json.loads(path.read_text())


def pick(row, keys):
    return {key: row[key] for key in keys.split()}


def segment(row):
    return pick(row, "peak end days S B Bbeta Bstar delta")


def evaluation(row):
    result = {
        **pick(row, "days beta alpha rho trackingError L Lbeta Lstar daysD daysN"),
        "vol": {k: row[k]["sigma"] for k in ("S", "B")},
        "volRatio": row["sigmaRatio"],
        "mdd": {k: 100 * row[k]["MDD"] for k in ("S", "B", "Bbeta", "Bstar")},
        "sharpe": {k: row[k]["sharpe"] for k in ("S", "B")},
        "ann": {k: 100 * row[k]["annualized"] for k in ("S", "B")},
        "k": row["sigmaRatio"],
        "segments": [segment(item) for item in row["segments"]],
        "betaD": row["beta_D"],
        "betaN": row["beta_N"],
        "br": row["betaRatio"],
        "dimson": {"betaD": row["dimsonBeta_D"], "betaN": row["dimsonBeta_N"],
                   "br": row["dimsonBetaRatio"]},
        "deltaShare": row["dominantEvent"]["positiveFraction"],
        "deltaMaxSegment": row["dominantEvent"]["peak"],
        "leaveOneOut": [dict(dropped=item["peak"], **pick(item, "L Lbeta"), br=item["betaRatio"])
                        for item in row["leaveOneOut"]],
    }
    if "placebo" in row:
        placebo = row["placebo"]
        result["placebo"] = dict(K=placebo["K"], countLE=placebo["le"], p=placebo["p"])
    if "merged2015" in row:
        merged = row["merged2015"]
        result["merged2015"] = dict(**pick(merged, "L Lbeta"), br=merged["betaRatio"])
    return result


def regression(row):
    return dict(slope=row["beta"], intercept=row["alpha"], seNW=row["neweyWest_se"],
                tNW=row["neweyWest_t"], r2=row["R2"], n=row["observations"])


def compact_evaluation(row, full=False):
    result = dict(volRatio=row["sigmaRatio"], mddS=100*row["S"]["MDD"],
                  mddB=100*row["B"]["MDD"], Lbeta=row["Lbeta"], br=row["betaRatio"])
    if full:
        result.update(L=row["L"], sharpeS=row["S"]["sharpe"], sharpeB=row["B"]["sharpe"],
                      annS=100*row["S"]["annualized"], annB=100*row["B"]["annualized"])
    return result


def map_replication(replica, schema):
    main_window = replica["W1"]
    expected = {}
    expected["meta"] = pick(replica["meta"], "study prereg lastDateUsed rfDaily fee tau rebalanceCost status")
    expected["inputs"] = replica["inputs"]
    expected["calendar"] = dict(source=replica["calendar"])
    for window in ("W1", *WINDOWS, "E1"):
        row = replica[window]
        expected["calendar"][window] = pick(row, "days")
        if window in ("W1", "E1"):
            expected["calendar"][window].update({"from": row["start"], "to": row["end"]})
    expected["W1"] = {c: evaluation(main_window[c]) for c in CANDIDATES}
    expected["halves"] = {w: {c: evaluation(replica[w][c]) for c in CANDIDATES} for w in WINDOWS}

    expected["ruleVersion"] = {key.replace("/", "~"): val for key, val in
                               main_window["methodologyVersions"].items()}
    drift = main_window["betaDrift"]
    expected["drift"] = dict(blocks=len(drift["blocks"]), lastBlockDays=drift["blocks"][-1]["size"],
                             **pick(drift, "meanBeta varBeta meanSe2"), drift=drift["estimate"])
    jensen = main_window["JensenBaseline"]
    expected["diversificationBaseline"] = dict(rho=jensen["rho"], baseline=jensen["pureDiversification"])
    expected["worstRolling36m"] = {}
    expected["crash2015"] = {}
    for name in CANDIDATES:
        row = main_window[name]["rolling36Worst"]
        expected["worstRolling36m"][name] = {"relative": row["relativeNAV"],
                                            "from": row["start"], "to": row["end"]}
        expected["crash2015"][name] = segment(main_window[name]["crash2015"])
    rates = main_window["rates"]
    expected["rates"] = dict(**regression(rates), months=rates["observations"],
                            upMonths=rates["up"]["count"], downMonths=rates["down"]["count"],
                            meanDiffUp=rates["up"]["meanExcess"], meanDiffDown=rates["down"]["meanExcess"],
                            mustWriteTailwind=rates["rateTailwind"])
    costs = main_window["costSensitivity"]
    expected["sensitivity"] = {}
    for target, source in COSTS.items():
        expected["sensitivity"][target] = {}
        for name in CANDIDATES:
            cost = costs[source][name]
            windows = cost["windows"]
            expected["sensitivity"][target][name] = {
                "sharpeS": windows["W1"]["S"]["sharpe"], "sharpeB": windows["W1"]["B"]["sharpe"],
                "annS": 100*windows["W1"]["S"]["annualized"],
                "annB": 100*windows["W1"]["B"]["annualized"],
                "halvesSharpe": {"sS": windows["W1a"]["S"]["sharpe"], "sB": windows["W1a"]["B"]["sharpe"]},
                "halvesSharpeB": {"sS": windows["W1b"]["S"]["sharpe"], "sB": windows["W1b"]["B"]["sharpe"]},
                **pick(cost, "G6 G7"),
            }
    contrasts = {code: row["sigmaRatios"] for code, row in main_window["alternateBenchmarks"].items()}
    expected["contrastBenchmarks"] = contrasts
    expected["verdict"] = {}
    for name in CANDIDATES:
        verdict = replica["decisions"][name]
        downgraded = verdict["downgrade"]
        dominant = main_window[name]["dominantEvent"]
        downstream = dominant["leaveOut"]
        expected["verdict"][name] = {
            "gates": verdict["gates"],
            "downgrades": {
                "D1": dict(triggered=downgraded["D1"], note=replica["W2"]["status"]),
                "D2": dict(triggered=downgraded["D2"], dropped=dominant["peak"],
                           LbetaWithout=downstream["Lbeta"], brWithout=downstream["betaRatio"],
                           deltaShare=dominant["positiveFraction"]),
                "D3": dict(triggered=downgraded["D3"], note=replica["E5"]["status"],
                           byCase={target: pick(costs[source][name], "G6 G7") for target, source in COSTS.items()}),
                "D4": dict(triggered=downgraded["D4"], **{key: row[name] for key, row in contrasts.items()}),
            },
            "falsified": verdict["grade"] == 1,
            "level": verdict["label"],
            "levelStatus": replica["W2"]["status"] if verdict["preliminary"] else "final",
            "noExtraDrawdownFlag": verdict["historicalNoBeyondDeRisking"],
            "holmP": main_window[name]["placebo"]["holmP"],
            "rawP": main_window[name]["placebo"]["p"],
        }
    e6 = replica["E6"]
    expected["explore"] = {
        "E1": {c: evaluation(replica["E1"][c]) for c in CANDIDATES},
        "E2": {code: {w: compact_evaluation(replica["E2"][w][code]) for w in ("W1", "E1")}
               for code in replica["E2"]["W1"]},
        "E3": {code: regression(row) for code, row in replica["E3"].items()},
        "E4": compact_evaluation(replica["E4"], full=True),
        "E5": pick(replica["E5"], "status"),
        "E6": {"from": e6["start"], "to": e6["end"], "annH00300tau5": 100*e6["model"],
               "annN00300": 100*e6["N00300"], "diff": 100*e6["annualizedDifference"]},
    }
    expected["W2"] = pick(replica["W2"], "status")
    if replica["meta"]["clarification"] != "CLARIFY-1":
        raise ValueError("Replication does not implement CLARIFY-1")
    expected["assumptions"] = [f"A{i}" for i in range(1, 14)]

    groups = set(schema["properties"]) ^ expected.keys()
    if groups:
        raise ValueError(f"Schema top-level coverage changed: {sorted(groups)}")
    evaluations = list(expected["W1"].values()) + list(expected["explore"]["E1"].values())
    evaluations += [row for pair in expected["halves"].values() for row in pair.values()]
    eval_keys = set(schema["$defs"]["evaluation"]["properties"])
    if set().union(*(row.keys() for row in evaluations)) != eval_keys:
        raise ValueError("Schema evaluation fields changed")
    verdict_keys = set(schema["properties"]["verdict"]["additionalProperties"]["properties"])
    if any(set(row) != verdict_keys for row in expected["verdict"].values()):
        raise ValueError("Schema verdict fields changed")
    return expected


def normalize_text(path, value):
    if not isinstance(value, str):
        return value
    if path.startswith("assumptions["):
        match = re.match(r"A\d+(?=\s|$)", value)
        return match[0] if match else value
    if path in ("W2.status", "meta.status") or path.endswith(("levelStatus", "D1.note")):
        if any(word in value for word in ("W2 待读", "未计算（PREREG 第五节")):
            return "W2_pending"
    if path == "explore.E5.status" or path.endswith("D3.note"):
        if any(word in value for word in ("not_computed", "本轮未取数", "E5 跟踪差规则待 E5 取数")):
            return "not_computed"
    return value


def json_value(value):
    return "<missing>" if value is ABSENT else value


def leaf_checks(left, right, path=""):
    if path in METADATA:
        return
    if (isinstance(left, dict) and (isinstance(right, dict) or right is ABSENT)
            or isinstance(right, dict) and left is ABSENT):
        a = {} if left is ABSENT else left
        b = {} if right is ABSENT else right
        if a or b:
            for key in sorted(a.keys() | b.keys()):
                yield from leaf_checks(a.get(key, ABSENT), b.get(key, ABSENT),
                                       f"{path}.{key}" if path else key)
            return
    if (isinstance(left, list) and (isinstance(right, list) or right is ABSENT)
            or isinstance(right, list) and left is ABSENT):
        a = [] if left is ABSENT else left
        b = [] if right is ABSENT else right
        if a or b:
            for i in range(max(len(a), len(b))):
                yield from leaf_checks(a[i] if i < len(a) else ABSENT, b[i] if i < len(b) else ABSENT,
                                       f"{path}[{i}]")
            return
    if type(left) in (int, float) and type(right) in (int, float):
        if type(left) is type(right) is int:
            matched, delta = left == right, abs(left-right)
        else:
            delta = abs(left-right)
            matched = isfinite(delta) and delta <= ATOL
    else:
        matched = type(left) is type(right) and normalize_text(path, left) == normalize_text(path, right)
        delta = None
    yield dict(path=path, matched=matched, primary=json_value(left), replication=json_value(right),
               absoluteDifference=delta)


def monte_carlo_checks(replica, power):
    sim = replica["independentH0"]
    settings, frozen = power["settings"], power["forward"]
    for phase, cells, frozen_cells in (
        ("f1", sim["f1"], frozen["F1"]["validation_H0vol"]),
        ("f2", sim["f2"], frozen["F2"]["validation_H0"]),
    ):
        if cells.keys() != frozen_cells.keys():
            raise ValueError(f"Missing or unexpected H0 cells in {phase}")
        for cell, original in frozen_cells.items():
            for candidate in CANDIDATES:
                ranked = cells[cell][candidate]
                observed = {"overall": ranked} if phase == "f1" else ranked
                expected_buckets = ("overall",) if phase == "f1" else ("overall", "b1", "b2", "b3")
                if set(observed) != set(expected_buckets):
                    raise ValueError(f"Missing or unexpected H0 buckets in {phase}.{cell}.{candidate}")
                for bucket in expected_buckets:
                    trial = observed[bucket]
                    p1 = original[candidate] if phase == "f1" else original[candidate][bucket]
                    p2 = trial["p"]
                    reference_n = settings["NPATH"] if bucket == "overall" else original[candidate][f"n{bucket[1:]}"]
                    n = min(reference_n, trial["N"])
                    path = f"independentH0.{phase}.{cell}.{candidate}.{bucket}"
                    if n <= 0 or not (0 <= p1 <= 1 and 0 <= p2 <= 1):
                        raise ValueError(f"Invalid H0 probability or sample at {path}")
                    if abs(p2 - trial["passes"] / trial["N"]) > ATOL:
                        raise ValueError(f"H0 probability disagrees with its count at {path}")
                    pooled = (p1+p2)/2
                    tolerance = 3*sqrt(pooled*(1-pooled)/n) + 1/n
                    delta = abs(p1-p2)
                    yield dict(path=path, matched=delta <= tolerance, primary=p1, replication=p2,
                               absoluteDifference=delta, tolerance=tolerance, N=n)


def compare(primary, replica, schema, power, power_sha):
    expected = map_replication(replica, schema)
    deterministic = list(leaf_checks(primary, expected))
    replay = list(leaf_checks(
        {"byteIdentical": True, "sha256": power_sha}, replica.get("frozenPowerReplay", ABSENT),
        "frozenPowerReplay"))
    random = list(monte_carlo_checks(replica, power))
    groups = {"schemaDeterministic": deterministic, "frozenPowerReplay": replay, "monteCarlo": random}
    return {
        "counts": {name: {"checked": len(rows), "different": sum(not row["matched"] for row in rows)}
                   for name, rows in groups.items()},
        "maxMatchedDeterministicAbsoluteDifference": max((row["absoluteDifference"] for row in deterministic
                  if row["matched"] and row["absoluteDifference"] is not None), default=None),
        "different": [row for rows in groups.values() for row in rows if not row["matched"]],
    }


def self_test(primary, replica, schema, power, power_sha):
    changed = deepcopy(primary)
    changed["W1"]["C1"]["volRatio"] += 1e-6
    changed["W1"]["C1"]["segments"][0]["S"] += 1e-6
    changed["halves"]["W1b"]["C1"]["leaveOneOut"][0]["L"] = 0.0
    changed["explore"]["E2"]["H20955"]["E1"]["mddB"] += 1e-6
    changed["verdict"]["C1"]["gates"]["G1"] = True
    changed["calendar"]["W1"]["days"] += 1
    del changed["rates"]["slope"]
    changed["explore"]["E6"]["unexpected"] = 0
    changed["explore"]["E6"]["diff"] += 1e-11
    sim_changed = deepcopy(replica)
    sim_changed["W1"]["C1"]["placebo"]["le"] += 1
    sim_changed["W1"]["C1"]["placebo"]["p"] += .1
    sim_changed["inputs"]["000300"]["sha256"] = "tampered"
    trial = sim_changed["independentH0"]["f1"]["H0vol_iid_rho0.65"]["C1"]
    trial["passes"] = trial["N"] // 2
    trial["p"] = trial["passes"] / trial["N"]
    baseline = {row["path"] for row in compare(primary, replica, schema, power, power_sha)["different"]}
    actual = {row["path"] for row in compare(changed, sim_changed, schema, power, power_sha)["different"]}
    expected = {
        "W1.C1.volRatio", "W1.C1.segments[0].S", "halves.W1b.C1.leaveOneOut[0].L",
        "explore.E2.H20955.E1.mddB", "verdict.C1.gates.G1", "calendar.W1.days", "rates.slope",
        "explore.E6.unexpected", "W1.C1.placebo.countLE", "W1.C1.placebo.p", "verdict.C1.rawP",
        "inputs.000300.sha256", "independentH0.f1.H0vol_iid_rho0.65.C1.overall",
    }
    if actual - baseline != expected or "explore.E6.diff" in actual:
        raise AssertionError(f"Mutation coverage mismatch: expected {expected}, actual extra {actual-baseline}")
    def mutate_leaves(value):
        if isinstance(value, dict):
            return {key: mutate_leaves(val) for key, val in value.items()}
        if isinstance(value, list):
            return [mutate_leaves(val) for val in value]
        return "__artificial_mutation__"

    projected = map_replication(replica, schema)
    matched = list(leaf_checks(projected, projected))
    sweep = list(leaf_checks(mutate_leaves(projected), projected))
    if {row["path"] for row in matched} != {row["path"] for row in sweep if not row["matched"]}:
        raise AssertionError("An artificial mutation of a projected field was not detected")
    return dict(targetedPaths=len(expected), schemaLeafSweep=len(sweep))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--primary", type=Path, default=STUDY / "results.json")
    parser.add_argument("--replication", type=Path, default=HERE / "results.json")
    parser.add_argument("--schema", type=Path, default=STUDY / "results.schema.json")
    parser.add_argument("--power", type=Path, default=STUDY / "power-results.json")
    parser.add_argument("--self-test", action="store_true", help="Verify detection with in-memory mutated results")
    args = parser.parse_args()
    inputs = [load(path) for path in (args.primary, args.replication, args.schema, args.power)]
    inputs.append(sha256(args.power.read_bytes()).hexdigest())
    report = compare(*inputs)
    if args.self_test:
        report["selfTest"] = self_test(*inputs)
    print(json.dumps(report, ensure_ascii=False, indent=2, allow_nan=False))
    return 1 if report["different"] else 0


if __name__ == "__main__":
    raise SystemExit(main())
