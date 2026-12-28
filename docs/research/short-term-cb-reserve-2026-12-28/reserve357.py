"""First passage distribution for historical subscription cash, no future signals."""

import csv
import gzip
import json
import math
from collections import defaultdict
from datetime import date
from fractions import Fraction
from itertools import accumulate, groupby, product
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
SOURCE = HERE.parent / "short-term-cb-lottery-2026-12-28"
CASES = ("base", "aligned", "delay", "joint")
LIMITS = range(1, 6)


def load():
    with gzip.open(SOURCE / "blocks.json.gz", "rt") as f:
        blocks = json.load(f)
    with (SOURCE / "issues.csv").open() as f:
        rows = list(csv.DictReader(f))
    assert len(rows) == len({r["code"] for r in rows}) == 359 and all(
        "2022-08-01" <= r["sub"] <= "2026-11-30" for r in rows
    )
    assert rows == sorted(rows, key=lambda r: (r["sub"], r["code"]))
    for r in rows:
        assert r["sub"] < r["pay"] < r["listing"] and r["sold"] == "True"
        r.update(blocks[r["code"]])
        for field in ["starts", "aligned"]:
            n = int(r["units"])
            w = r[field]
            assert sum(w) == (n - 999 if field == "starts" else n // 1000)
            assert all(v >= 0 for v in w) and w[-1] > 0
            mean = sum(i * v for i, v in enumerate(w)) / sum(w)
            assert (
                abs(mean - float(r["mu" if field == "starts" else "alignedMu"])) < 1e-13
            )
    return rows


def joint(weights, common):
    """Mass and per-issue lot counts on one subscription date."""
    probs = [[Fraction(n, sum(w)) for n in w] for w in weights]
    if not common:
        for h in product(*(range(len(p)) for p in probs)):
            mass = math.prod(p[i] for p, i in zip(probs, h))
            if mass:
                yield h, float(mass)
    else:
        cdfs = [list(accumulate(p)) for p in probs]
        cuts = sorted({0, *(q for c in cdfs for q in c)})
        for a, b in zip(cuts, cuts[1:]):
            yield tuple(sum(q < b for q in c) for c in cdfs), float(b - a)


def calendar(rows, case):
    events = []
    for _, g in groupby(rows, key=lambda r: r["sub"]):
        batch = list(g)
        assert len({r["pay"] for r in batch}) == 1
        day = date.fromisoformat(batch[0]["pay"]).toordinal()
        assert not events or events[-1][0] < day
        ends = [
            date.fromisoformat(r["listing"]).toordinal() + 3 * (case == "delay")
            for r in batch
        ]
        weights = [r["aligned" if case == "aligned" else "starts"] for r in batch]
        masses = defaultdict(float)
        for h, mass in joint(weights, case == "joint"):
            key = tuple(sorted(e for e, n in zip(ends, h) for _ in range(n)))
            masses[key] += mass
        assert abs(sum(masses.values()) - 1) < 1e-12
        events.append((day, dict(masses)))
    return events


def daily(events):
    """Unconditional one-date probabilities via independent convolutions across batches."""
    out = []
    for day, _ in events:
        pmf = np.array([1.0])
        for d, law in events:
            if d > day:
                break
            dist = defaultdict(float)
            for ends, m in law.items():
                dist[sum(e >= day for e in ends)] += m
            if max(dist):
                pmf = np.convolve(pmf, [dist[i] for i in range(max(dist) + 1)])
        assert abs(sum(pmf) - 1) < 1e-12
        out.append((len(pmf) - 1, [float(sum(pmf[k + 1 :])) for k in LIMITS]))
    return out


def first(events, k):
    # Only paths with no breach yet survive. Identical release schedules can merge.
    states = {(): 1.0}
    flows = []
    for i, (day, law) in enumerate(events):
        tomorrow = events[i + 1][0] if i + 1 < len(events) else math.inf
        next_states = defaultdict(float)
        breach = old = new = 0.0
        options = [
            (len(add), tuple(x for x in add if x >= tomorrow), p)
            for add, p in law.items()
        ]
        for pending, weight in states.items():
            keep = tuple(x for x in pending if x >= tomorrow)
            for size, remain, p in options:
                m = weight * p
                if len(pending) + size > k:
                    breach += m
                    old += len(pending) * m
                    new += size * m
                else:
                    key = tuple(sorted(keep + remain)) if remain else keep
                    next_states[key] += m
        states = next_states
        flows.append([breach, old, new])
    assert abs(sum(states.values()) + math.fsum(f[0] for f in flows) - 1) < 1e-10
    return flows


def solve(rows, case):
    events = calendar(rows, case)
    raw = daily(events)
    series = [
        dict(
            date=date.fromordinal(d).isoformat(),
            upper=m,
            point=q,
            first=[],
            old=[],
            new=[],
        )
        for (d, _), (m, q) in zip(events, raw)
    ]
    summary = []
    for j, k in enumerate(LIMITS):
        flow = first(events, k)
        for r, (p, old, new) in zip(series, flow):
            assert -1e-14 <= p <= r["point"][j] + 1e-12
            r["first"].append(p)
            r["old"].append(old / p if p else None)
            r["new"].append(new / p if p else None)
        total = math.fsum(f[0] for f in flow)
        point = [r["point"][j] for r in series]
        assert max(point) - 1e-12 <= total <= min(1, sum(point)) + 1e-12
        summary.append(
            dict(
                limit=k * 1000,
                risk=total,
                highest=max(point),
                sumDays=sum(point),
                old=sum(f[1] for f in flow) / total,
                new=sum(f[2] for f in flow) / total,
            )
        )
    biggest = max(series, key=lambda r: r["upper"])
    return dict(
        summary=summary,
        maximum=biggest["upper"] * 1000,
        date=biggest["date"],
        series=series,
    )


if __name__ == "__main__":
    rows = load()
    results = {}
    for case in CASES:
        r = results[case] = solve(rows, case)
        print(
            case,
            r["maximum"],
            r["date"],
            [round(v["risk"], 8) for v in r["summary"]],
            flush=True,
        )
    (HERE / "results.json").write_text(
        json.dumps(results, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
        + "\n"
    )
