"""Rebuild signals with a separate sorted list and cash flows with Decimal."""

import csv
import json
import math
from datetime import date
from decimal import Decimal as D
from pathlib import Path

HERE = Path(__file__).resolve().parent


def main():
    with (HERE / "issues.csv").open() as f:
        rows = list(csv.DictReader(f))
    stats = json.loads((HERE / "results.json").read_text())
    proof = json.loads((HERE / "proof.json").read_text())
    tape = []
    for r in rows:
        assert r["notice"].split("/")[1] < r["listing"]
        days = (date.fromisoformat(r["listing"]) - date.fromisoformat(r["pay"])).days
        assert days == int(r["days"]) > 0
        gain = D(r["opening"]) * D("9.985") - 1000 - D(20) * days / 365
        lots = D(r["hands"])
        if r["code"] in proof:
            p = proof[r["code"]]
            assert all(
                p.get(k) for k in ["stockOK", "cap", "payOK", "subOK", "offerHash"]
            )
            (rate,) = {D(v) for s in p["notices"] for v in s["values"]}
            assert abs(rate * 10 - lots) < D("1e-11")
            lots = rate * 10
        assert abs(D(r["expected"]) - gain * lots) < D("1e-7")
        tape.append((r["listing"], r["code"], gain, gain * lots))
    tape.sort()
    totals = {k: [] for k in ["F", "A", "B"]}
    year = []
    gap = 0
    for r in rows:
        known = [x for x in tape if x[0] < r["sub"]]
        assert (
            len(known) == int(r["seen"])
            and (known[-1][0] if known else "") == r["last"]
        )
        x = next(t[3] for t in tape if t[1] == r["code"])
        totals["F"].append(x)
        for i, key in enumerate(["A", "B"], 2):
            mean = sum(t[i] for t in known[-10:]) / D(10)
            if len(known) >= 10:
                assert abs(D(r["avg" + key]) - mean) < D("1e-7")
            ok = len(known) < 10 or mean > 0
            assert str(ok) == r[key]
            totals[key].append(x if ok else D(0))
        if r["sub"].startswith("2018"):
            year.append(x)
        if r["code"] in proof and not r["qq"]:
            gap += 1
    g = stats["groups"]["all"]
    for k, data in totals.items():
        assert abs(float(sum(data)) - (g["F"] if k == "F" else g[k]["net"])) < 1e-6
        if k == "F":
            continue
        for ref in ("zero", "full"):
            diffs = [
                float(v - (y if ref == "full" else 0))
                for v, y in zip(data, totals["F"], strict=True)
            ]
            mean = math.fsum(diffs) / len(diffs)
            residual = [0.0] * 111
            for r, delta in zip(rows, diffs, strict=True):
                day = date.fromisoformat(r["sub"])
                residual[12 * (day.year - 2017) + day.month - 9] += delta - mean
            var = math.fsum(
                a * b * (1 - abs(i - j) / 3)
                for i, a in enumerate(residual)
                for j, b in enumerate(residual)
                if abs(i - j) < 3
            )
            assert (
                abs(stats["tests"][k][ref]["t"] - math.fsum(diffs) / math.sqrt(var))
                < 1e-9
            )
    z = {
        "issues": len(rows),
        "extra": len(proof),
        "missingQQ": gap,
        "expected": {k: float(sum(v)) for k, v in totals.items()},
        "omitWorst2018": [float(sum(sorted(year)[i:])) for i in range(4)],
    }
    (HERE / "audit.json").write_text(json.dumps(z, indent=2) + "\n")
    print(z)


if __name__ == "__main__":
    main()
