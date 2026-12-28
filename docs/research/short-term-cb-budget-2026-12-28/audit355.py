"""Independent cash check, daily outstanding principal and loss-probability bounds."""

import csv
import json
from datetime import date
from fractions import Fraction as F
from math import ceil, floor, isclose, prod
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
CENTS = list(range(0, 201, 5))


def cdf(rows, prices, rounding):
    """P(sum of rounded gains < total time cost), with signed support shifted to zero."""
    step = [rounding(gain * 100) for gain, p in rows]
    offsets = [min(0, s * (len(p) - 1)) for s, (_, p) in zip(step, rows)]
    thresholds = np.array(prices) * len(rows) - sum(offsets)
    cap = int(max(thresholds))
    if cap <= 0:
        return [0.0] * len(prices)
    mass = np.zeros(cap)
    mass[0] = 1
    for s, m, (_, pmf) in zip(step, offsets, rows):
        new = np.zeros_like(mass)
        for j, p in enumerate(pmf):
            start = s * j - m
            if start < cap:
                new[start:] += mass[: cap - start] * p
        mass = new
    return np.r_[0.0, mass.cumsum()][thresholds.clip(min=0)].tolist()


def excess(scheduled):
    events = sorted({d for a, b, p in scheduled for d in [a, b]})
    total = 0.0
    for t, u in zip(events, events[1:]):
        pmf = np.ones(1)
        for a, b, p in scheduled:
            if a <= t < b:
                pmf = np.convolve(pmf, p)
        total += (u - t).days * sum(j * pr for j, pr in enumerate(pmf[3:], 1))
    return total * 40 / 365


def verify():
    raw = json.loads((HERE / "results.json").read_text())
    counts = json.loads((HERE / "blocks.json").read_text())
    with (HERE / "issues.csv").open() as f:
        rows = list(csv.DictReader(f))
    out = {"cents": CENTS}
    for w, all_pmfs in counts.items():
        assert len(rows) == len(all_pmfs) == 359
        out[w] = {}
        for strategy in ["A", "B"]:
            z = raw[w][strategy]
            gains = []
            dates = []
            cash = 0
            value = 0
            hands = 0
            for r, weights in zip(rows, all_pmfs):
                large = int(r["face"]) >= 1_000_000_000
                assert large == (r["large"] == "True")
                if strategy == "B" and not large:
                    continue
                p = np.array(weights) / sum(weights)
                qty = F(sum(j * v for j, v in enumerate(weights)), sum(weights))
                a, b = map(date.fromisoformat, [r["pay"], r["listing"]])
                c = 10 * F(r["open"]) * F(9985, 10000) - 1000
                gain = c - F(20 * (b - a).days, 365)
                assert isclose(
                    float(gain * qty - 1), float(r["profit" + w]), abs_tol=1e-10
                )
                gains.append((gain, p))
                dates.append((a, b, p))
                hands += qty
                cash += c * qty
                value += gain * qty - 1
            assert len(dates) == z["n"]
            assert isclose(float(value), z["net"], abs_tol=1e-9)
            assert isclose(float(hands), z["hands"], abs_tol=1e-10)
            assert isclose(prod(p[0] for _, p in gains), z["noHit"])
            lo = cdf(gains, CENTS, ceil)
            hi = cdf(gains, CENTS, floor)
            assert all(a <= b + 1e-12 for a, b in zip(lo, hi))
            i = CENTS.index(100)
            assert lo[i] - 0.006 <= z["loss"] <= hi[i] + 0.006
            extra = excess(dates)
            span = (
                max(date.fromisoformat(r["listing"]) for r in rows) - date(2022, 8, 1)
            ).days
            assert span == raw[w]["reserveDays"]
            reserve = float(cash) - len(dates) - span * 40 / 365 - extra
            assert abs(reserve - z["reserveNet"]) < 10
            out[w][strategy] = dict(
                lossLow=lo, lossHigh=hi, reserve=reserve, extra=extra
            )
            print(w, strategy, lo[i], hi[i], reserve, extra)
    (HERE / "audit.json").write_text(json.dumps(out, allow_nan=False, indent=2) + "\n")


if __name__ == "__main__":
    verify()
