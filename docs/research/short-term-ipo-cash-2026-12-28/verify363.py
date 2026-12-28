"""Independent replay: uniform starting number, actual suffix hits and dated cash ledger."""

import gzip
import json
import math
import re
from collections import defaultdict
from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent
IPO = ROOT.with_name("short-term-ipo-2026-12-28")
N = 20000


def read(path, name):
    return json.loads(gzip.decompress((path / (name + ".json.gz")).read_bytes()))


def offers():
    fixes = read(IPO, "corrections")
    for info in read(IPO, "inputs") + read(IPO, "extra"):
        code = info["SECURITY_CODE"]
        if not code.startswith("688"):
            continue
        terms = (
            fixes[code]["terms"]
            if code in fixes
            else re.findall(r"\d{3,}", info["BALLOT_NUM"])
        )
        total = round(info["ONLINE_VA_SHARES"] * 20)
        hits = np.sort(
            np.concatenate(
                [np.arange(int(t), total, 10 ** len(t), dtype=np.int64) for t in terms]
            )
        )
        assert len(hits) * 500 == info["ONLINE_ISSUE_NUM"]
        cost = int(Decimal(str(info["ISSUE_PRICE"])) * 50000)
        price = Decimal(str(info["OPEN_PRICE"])) * 50000
        cash = int(
            price - max(Decimal(500), (price / 400).quantize(1, rounding=ROUND_HALF_UP))
        )
        cap = min(20, int(info["TOP_APPLY_MARKETCAP"] * 2))
        yield (
            info["APPLY_DATE"][:10],
            code,
            info["BALLOT_PAY_DATE"][:10],
            info["LISTING_DATE"][:10],
            total,
            hits,
            cost,
            cash,
            cap,
        )


def direct(items, amount):
    rng = np.random.default_rng(9363)
    free = np.full(N, amount * 100, dtype=np.int64)
    active = np.zeros(N, dtype=np.int64)
    pending = {}
    timeline = defaultdict(list)
    for issue in items:
        sub, code, pay, listed, *_ = issue
        for when, phase in [(sub, 0), (pay, 1), (listed, 2)]:
            timeline[when].append((phase, code, issue))
    no_hit = 0
    times = np.zeros(N, dtype=np.int64)
    for d in sorted(timeline):
        for phase, code, order in sorted(timeline[d]):
            _, _, _, _, total, hits, unit, recovery, cap = order
            if phase == 0:
                w = np.clip(free // unit, 0, cap)
                free -= unit * w
                assert free.min() >= 0
                times += w > 0
                pending[code] = w
            elif phase == 1:
                w = pending[code]
                valid = np.flatnonzero(w)
                size = w[valid]
                first = rng.integers(0, total - size + 1)
                qty = hits.searchsorted(first + size) - hits.searchsorted(first)
                assert np.all(qty <= size)
                free[valid] += (size - qty) * unit
                active[valid] += qty
                pending[code] = (valid, qty)
            else:
                idx, qty = pending.pop(code)
                free[idx] += qty * recovery
    assert not pending
    no_hit = float((active == 0).mean())
    days = (date.fromisoformat(max(timeline)) - date.fromisoformat(min(timeline))).days
    excess = free / 100 - amount - amount * days / 18250 - times
    return {
        "mean": float(excess.mean()),
        "se": float(excess.std(ddof=1) / math.sqrt(N)),
        "zero": no_hit,
        "loss": float((excess < 0).mean()),
        "attempts": float(times.mean()),
        "lots": float(active.mean()),
    }


def audit():
    report = read(ROOT, "results")
    ledger = list(offers())
    assert len(ledger) == 562
    tests = []
    for period, items in [
        ("all", ledger),
        ("since", [r for r in ledger if r[0] >= "2022"]),
    ]:
        for key, stats in report[period].items():
            r = direct(items, int(key))
            x = stats["open"]
            z = abs(r["mean"] - x["mean"]) / math.hypot(x["se"], r["se"])
            assert z < 6
            for name in ["loss", "zero"]:
                p = x[name]
                assert (
                    abs(r[name] - p)
                    <= 6 * math.sqrt(p * (1 - p) * (1 / N + 1 / 100000)) + 1 / N
                )
            tests.append(dict(period=period, capital=int(key), z=z, **r))
            print(period, key, round(z, 3), flush=True)
    return {"runs": N, "checks": tests}


if __name__ == "__main__":
    (ROOT / "audit.json").write_text(json.dumps(audit(), indent=2) + "\n")
