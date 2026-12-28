"""Replay individual cash flows independently from the first-passage recursion."""

import csv
import gzip
import json
import math
from datetime import date
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent
PARENT = ROOT.parent / "short-term-cb-lottery-2026-12-28"
N = 200000


def validate(d, r):
    a, b = d["first"], d["last"]
    assert b - a + 1 == int(r["units"])
    all_suffix = d["suffix"]
    assert len(all_suffix) == len(set(all_suffix))
    n = 0
    for s in all_suffix:
        assert s.isdigit() and not any(s != t and s.endswith(t) for t in all_suffix)
        m = 10 ** len(s)
        n += (b - int(s)) // m - (a - 1 - int(s)) // m
    assert n == d["wins"] == int(r["wins"])


def count(d, u):
    """Number of occurrences of each residue in [start,start+999]."""
    offset = np.floor(u * (d["last"] - d["first"] - 998)).astype(np.int64)
    start = d["first"] + offset
    assert start.max() + 999 <= d["last"]
    n = np.zeros(len(u), dtype=np.int16)
    for length in {len(s) for s in d["suffix"]}:
        period = 10**length
        full, left = divmod(1000, period)
        residues = start % period
        for s in d["suffix"]:
            if len(s) == length:
                opposite = int(s) - residues
                n += full
                n += ((opposite >= 0) & (opposite < left)) | (opposite + period < left)
    return n


def replay(rows, blocks, draws, case, seed, n):
    rng = np.random.default_rng(seed)
    # Reuse date-percentiles only within a batch except in the fixed-queue scenario.
    previous = None
    events = []
    for r in rows:
        code = r["code"]
        if previous is None or (
            case != "fixed" and (r["sub"] != previous or case not in ("joint", "queue"))
        ):
            u = rng.random(n)
        previous = r["sub"]
        if case in ("queue", "fixed", "random"):
            lots = count(draws[code], u)
        else:
            w = blocks[code]["aligned" if case == "aligned" else "starts"]
            lots = np.searchsorted(np.cumsum(w), u * sum(w), side="right")
        assert 0 <= lots.min() and lots.max() <= len(blocks[code]["starts"]) - 1
        lots = lots.astype(np.int8)
        events.append((date.fromisoformat(r["pay"]).toordinal(), 0, lots))
        events.append(
            (
                date.fromisoformat(r["listing"]).toordinal() + 3 * (case == "delay"),
                1,
                lots,
            )
        )
    peak = np.zeros(n, dtype=np.int16)
    outstanding = peak.copy()
    for day, release, amt in sorted(events, key=lambda x: x[:2]):
        if release:
            outstanding -= amt
        else:
            outstanding += amt
            np.maximum(peak, outstanding, out=peak)
    assert not outstanding.any()
    return peak


def check(rates, exact, n):
    for rate, row in zip(rates, exact):
        p = row["risk"]
        assert abs(rate - p) <= 6 * math.sqrt(p * (1 - p) / n) + 1 / n


def main():
    results = json.loads((ROOT / "results.json").read_text())
    with (PARENT / "issues.csv").open() as f:
        rows = list(csv.DictReader(f))
    draws = json.load(gzip.open(PARENT / "draws.json.gz", "rt"))
    blocks = json.load(gzip.open(PARENT / "blocks.json.gz", "rt"))
    for r in rows:
        validate(draws[r["code"]], r)
    audit = {}
    for seed, case in enumerate(
        ["base", "aligned", "delay", "joint", "queue", "fixed", "random"], 357
    ):
        peak = replay(rows, blocks, draws, case, seed, N)
        rates = [float(np.mean(peak > k)) for k in range(1, 6)]
        if case in results or case == "random":
            check(rates, results["base" if case == "random" else case]["summary"], N)
        audit[case] = dict(
            seed=seed,
            n=N,
            frequency=np.bincount(peak).tolist(),
            risk=rates,
            se=[math.sqrt(p * (1 - p) / N) for p in rates],
        )
        print(case, rates, flush=True)
    previous = json.loads((PARENT / "results.json").read_text())["simulation"]["all"]
    theory = results["base"]["summary"]
    assert [
        next(r["limit"] for r in theory if 1 - r["risk"] >= q)
        for q in [0.05, 0.5, 0.95, 0.99]
    ] == previous["peak"]
    check([previous["above"]], theory[4:], 100000)
    (ROOT / "audit.json").write_text(json.dumps(audit, indent=2) + "\n")


if __name__ == "__main__":
    main()
