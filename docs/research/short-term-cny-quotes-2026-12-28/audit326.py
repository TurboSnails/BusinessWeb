"""Independent integer-cent replay from source rows. No imports from primary simulation."""

import csv
import gzip
import json
import math
from itertools import product
from pathlib import Path
from statistics import mean

P = Path(__file__).resolve().parent


def load(name):
    return json.loads((P / name).read_text())


def check(a, b):
    assert math.isclose(a, b, abs_tol=0.00001, rel_tol=1e-12), (a, b)


def settlement(p):
    def leg(i, k, sign):
        amt = p[i] * k
        fee = round(math.floor(amt / 100 + 0.50000001)) + 40 * k
        return sign * amt, fee

    parts = [leg(0, 200, -1), leg(1, 300, 1), leg(2, 200, 1), leg(3, 300, -1)]
    gross = math.fsum(a for a, _ in parts)
    cost = sum(b for _, b in parts) / 100
    return {"gross": gross, "net": gross - cost, "double": gross - 2 * cost}


def audit():
    raw = json.loads(gzip.decompress((P / "bars.json.gz").read_bytes()))
    original = load("../short-term-cny-spread-2026-12-26/results.json")["runs"]["open"][
        "rows"
    ]
    dayfile = P.parent / "short-term-futures-basis-2026-12-26/contracts.csv.gz"
    with gzip.open(dayfile, "rt") as f:
        days = {r["code"] + "-" + r["day"]: r for r in csv.DictReader(f)}
    report = load("results.json")
    stress = load("stress.json")
    strict = {}
    rawfilled = {}
    valid = set()
    for key, rows in raw.items():
        r = days[key]
        z = report["tape"][key]
        if not rows:
            assert not z["strict"] and not z["valid"] and not z["seen"]
            strict[key] = False
            continue
        clock = [int(b[0][11:13]) * 60 + int(b[0][14:16]) for b in rows]
        assert clock == list(range(570, 690, 5)) + list(range(780, 900, 5))
        assert all(b[0][:10].replace("-", "") == r["day"] for b in rows)
        a = [[float(f) for f in x[1:]] for x in rows]
        rawfilled[key] = a
        for o, h, l, c, v, t, _ in a:
            assert v > 0 and l <= o <= h and l <= c <= h
            assert (
                l - 1e-8 <= t / v / (200 if key.startswith("IC") else 300) <= h + 1e-8
            )
        assert z["valid"]
        valid.add(key)
        actual = (
            a[0][0],
            max(e[1] for e in a),
            min(e[2] for e in a),
            a[-1][3],
            sum(e[4] for e in a),
        )
        expected = tuple(
            float(r[k]) for k in ["open", "high", "low", "close", "volume"]
        )
        strict[key] = actual == expected
        assert z["strict"] == strict[key]
        check(sum(e[5] for e in a), float(r["turnover"]) * 10000)
        assert z["full"] == (strict[key] and a[-1][6] == float(r["oi"]))
    n = scenarios = cases = 0

    def worst_pair(lists, mode, direction):
        # Optimise the two independent times separately, including earlier/later orders.
        prices = []
        for i in (0, 2):
            paths = []
            for left, right in product(range(4), repeat=2):
                if mode == "first" and left + right > 0:
                    continue
                if mode == "lag" and left + right > 1:
                    continue
                p = [0.0, 0.0, 0.0, 0.0]
                p[i], p[i + 1] = lists[i][left], lists[i + 1][right]
                metric = settlement(p)["net" if direction else "gross"]
                paths.append((metric, p[i], p[i + 1]))
            prices.extend((min(paths) if direction else max(paths))[1:])
        return settlement(prices)

    for ix, o in enumerate(original):
        row = report["rows"][ix]
        for w, plan in o["windows"].items():
            v = row[w]
            a, b = plan["legs"]
            ids = [r["contract"] + "-" + r[d] for d in ["start", "end"] for r in (a, b)]
            assert ids == v["keys"] and v["valid"] == all(j in valid for j in ids)
            opening = [float(days[i]["open"]) for i in ids]
            assert opening == [a["entry"], b["entry"], a["exit"], b["exit"]]
            check(settlement(opening)["net"], plan["net"])
            n += 1
            for mode, result in v["runs"].items():
                prices = []
                for i, k in enumerate(ids):
                    side = i in (0, 3)
                    if mode == "open":
                        px = opening[i]
                    elif mode.endswith(("bad", "good")):
                        high = side == mode.endswith("bad")
                        if k not in valid or (
                            mode.startswith("strict") and not strict[k]
                        ):
                            px = float(days[k]["high" if high else "low"])
                        else:
                            px = rawfilled[k][0][1 if high else 2]
                    elif mode == "avg":
                        px = (
                            rawfilled[k][0][5]
                            / rawfilled[k][0][4]
                            / (200 if i % 2 == 0 else 300)
                        )
                    else:
                        offsets = {
                            "five": 1,
                            "ten": 2,
                            "quarter": 3,
                            "first": 0,
                            "ic5": 1,
                            "if5": 1,
                            "ic15": 3,
                            "if15": 3,
                        }
                        other = (
                            mode.startswith("if")
                            and i % 2 == 0
                            or mode.startswith("ic")
                            and i % 2 == 1
                        )
                        px = opening[i] if other else rawfilled[k][offsets[mode]][0]
                    prices.append(px)
                    check(px, result["prices"][i])
                for col, val in settlement(prices).items():
                    check(val, result[col])
                scenarios += 1
            for mode, group in stress.items():
                detail = group["rows"][ix]
                if w != "cny" and "other" not in detail:
                    continue
                worst = w == "cny"
                choices = []
                for i, k in enumerate(ids):
                    high = (i in (0, 3)) == worst
                    bound = float(days[k]["high" if high else "low"])
                    series = [x[1 if high else 2] for x in rawfilled.get(k, [])]
                    if not series or bound not in series:
                        series = [bound] * 4
                    choices.append(series[:4])
                target = detail["low"] if worst else detail["other"][w]
                replay = worst_pair(choices, mode, worst)
                for col, val in replay.items():
                    check(val, target[col])
                cases += 1
            assert (v["runs"]["open"]["net"] > 0) == (plan["net"] > 0)
    for mode in ("cny", "common"):
        for cond, z in report["stats"][mode].items():
            rows = [
                r
                for r in report["rows"]
                if all(
                    r[m][cond]
                    for m in (["cny"] if mode == "cny" else original[0]["windows"])
                )
            ]
            assert z["years"] == [r["year"] for r in rows]
            for key, t in z["scenarios"].items():
                y = [r["cny"]["runs"][key]["net"] for r in rows]
                check(t["mean"], mean(y))
                check(t["worst"], min(y))
                check(t["trim"], mean(sorted(y)[:-2]))
                assert t["wins"] == sum(a > 0 for a in y)
                if mode == "common":
                    for name, pair in [
                        ("near", ("before", "after")),
                        ("term", ("june", "sept")),
                    ]:
                        check(
                            t[name],
                            mean(y)
                            - mean(
                                r[w]["runs"][key]["gross"] for r in rows for w in pair
                            ),
                        )
    for z in stress.values():
        for name, pair in [("near", ("before", "after")), ("term", ("june", "sept"))]:
            for r in z["rows"]:
                if "other" in r:
                    check(
                        r[name],
                        r["low"]["net"] - mean(r["other"][w]["gross"] for w in pair),
                    )
    return {
        "windows": n,
        "days": len(valid),
        "bars": sum(map(len, raw.values())),
        "scenarios": scenarios,
        "stress": cases,
    }


if __name__ == "__main__":
    counts = audit()
    print(counts)
    (P / "audit.json").write_text(json.dumps(counts, indent=2) + "\n")
