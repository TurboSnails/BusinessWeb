"""Separate scalar cash ledger. Reconstruct draws and compare with combinatorics."""

import csv
import gzip
import hashlib
import json
import math
from collections import Counter, defaultdict
from datetime import date
from decimal import Decimal as D
from pathlib import Path

import numpy as np

HOME = Path(__file__).resolve().parent
ROOT = HOME.parent
N = 100000


def close(a, b):
    assert math.isclose(float(a), float(b), abs_tol=1e-7), (a, b)


def outside(k):
    return 1 - math.prod((1500 - k - j) / (1500 - j) for j in range(10))


def take(rng):
    draws = rng.integers(0, 1500, (N, 10), dtype=np.int32)
    while True:
        invalid = np.zeros(N, bool)
        for j in range(1, 10):
            invalid |= (draws[:, :j] == draws[:, j, None]).any(axis=1)
        if not invalid.any():
            return draws
        draws[invalid, :] = rng.integers(0, 1500, (sum(invalid), 10), dtype=np.int32)


def scalar(orders, fee, rate, mult):
    # Cash in 1e-7 yuan. Sell proceeds posted *after* all same-day payments.
    start = 1000 * 10**7
    cash = start
    filled = skipped = extra = 0
    active = set()
    for when, kind, k, receipt, days in orders:
        if kind == 0:
            if cash >= start:
                cash -= start
                active.add(k)
                filled += 1
                extra += days
            else:
                skipped += 1
        elif k in active:
            cash += receipt * mult * (10000 - fee) - 5 * 10**7
            active.remove(k)
    assert not active
    return (cash - start) / 10**7 - rate * (365 + extra) / 365, filled, skipped


def verify():
    r = json.loads((HOME / "results.json").read_text())
    with gzip.open(
        ROOT / "short-term-merger-exit-2026-12-28/initial.csv.gz", "rt"
    ) as f:
        positions = list(csv.DictReader(f))
    with gzip.open(ROOT / "short-term-allot-2026-12-25/issues.json.gz") as f:
        issues = {
            v["SECURITY_CODE"]: v
            for v in json.load(f)["rows"]
            if "2019" <= v["PUBLIC_START_DATE"] < "2023"
            and not v["SECURITY_CODE"].startswith("404")
        }
    with (HOME / "events.csv").open() as f:
        events = {v["code"]: v for v in csv.DictReader(f)}
    with gzip.open(ROOT / "short-term-newcb-2026-12-25/quotes.json.gz") as f:
        quotes = json.load(f)
    assert len(events) == 581 and events.keys() == issues.keys()
    rng = np.random.Generator(np.random.PCG64(375))
    checks = {}
    for year, st in r["years"].items():
        pos = {
            v["code"]: (j, v)
            for j, v in enumerate(v for v in positions if v["year"] == year)
        }
        eligible = defaultdict(list)
        encounter = set()
        free = defaultdict(float)
        diagnose = set()
        for k, it in issues.items():
            if it["PUBLIC_START_DATE"][:4] != year:
                continue
            v = events[k]
            price = D(str(it["FIRST_PER_PREPLACING"]))
            stock = it["CONVERT_STOCK_CODE"]
            day = it["SECURITY_START_DATE"][:10]
            held = (
                stock in pos
                and pos[stock][1]["entry"] < day
                and int(pos[stock][1]["q"]) > 0
            )
            assert bool(held) == (v["status"] in ("eligible", "shares", "amount"))
            if not held:
                continue
            j, row = pos[stock]
            encounter.add(j)
            q = int(row["q"])
            if q * price >= 1000:
                diagnose.add(j)
            if q < 1000 or price < 1:
                assert v["status"] != "eligible"
                continue
            assert v["status"] == "eligible" and int(v["slot"]) == j
            sub = it["PUBLIC_START_DATE"][:10]
            end, op, _, vol = quotes[k][0]
            gross = int(D(str(op)) * 1000)
            assert end == it["LISTING_DATE"][:10] and vol > 0 and gross > 70000
            after = max(0, (date.fromisoformat(end) - date(int(year) + 1, 1, 1)).days)
            eligible[j].extend([(sub, 0, k, 0, after), (end, 1, k, gross, 0)])
            free[j] += (
                gross * 0.009985
                - 1005
                - 20 * (date.fromisoformat(end) - date.fromisoformat(sub)).days / 365
            )
        close(outside(len(eligible)), st["qualify"])
        close(outside(len(encounter)), st["encounter"])
        close(outside(len(diagnose)), st["actual"])
        close(sum(free.values()) / 150, st["flexExact"])
        x = take(rng)
        assert (
            hashlib.sha256(x.astype("<i4").tobytes()).hexdigest()
            == r["drawHashes"][year]
        )
        ids = np.arange(1500)
        ids[~np.isin(ids, list(eligible))] = -1
        groups = Counter(
            tuple(sorted(j for j in basket if j != -1)) for basket in ids[x].tolist()
        )
        close(1 - groups[()] / N, st["flex"]["taken"])
        close(
            sum(n * sum(free[j] for j in g) for g, n in groups.items()) / N,
            st["flex"]["mean"],
        )
        for case, params in [
            ("reserve", (15, 20, 10)),
            ("cost", (65, 40, 10)),
            ("discount", (15, 20, 9)),
        ]:
            vals = []
            skips = trades = 0
            for g, n in groups.items():
                flow = sorted(item for j in g for item in eligible[j])
                profit, done, miss = scalar(flow, *params)
                vals.extend([profit] * n)
                skips += n * int(miss > 0)
                trades += n * done
            close(skips / N, st[case]["blocked"])
            close(trades / N, st[case]["orders"])
            close(math.fsum(vals) / N, st[case]["mean"])
            close(np.median(vals), st[case]["median"])
            close(sum(v < 0 for v in vals) / N, st[case]["loss"])
        checks[year] = {
            "draws": N,
            "uniqueEventSets": len(groups),
            "qualifyingStocks": len(eligible),
            "encounterStocks": len(encounter),
            "fullSharesStocks": len(diagnose),
            "noExercise": groups[()],
        }
    return checks


if __name__ == "__main__":
    result = verify()
    (HOME / "audit.json").write_text(json.dumps(result, indent=2) + "\n")
    print(result)
