"""L-401. Cash retained after CB sales. Run offline against the frozen sibling inputs."""
import csv
import gzip
import hashlib
import json
import math
from collections import defaultdict
from dataclasses import dataclass
from decimal import Decimal
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
LOTTERY = HERE.with_name("short-term-cb-lottery-2026-12-28")
FILES = [
    LOTTERY / "issues.csv",
    LOTTERY / "blocks.json.gz",
    HERE.with_name("short-term-cb-open-2026-12-28") / "prices.json",
    HERE.with_name("short-term-cb-reserve-2026-12-28") / "results.json",
    HERE.with_name("short-term-cb-pause-issues-2026-12-29") / "issues.csv",
]
SCALE = 10**6
LOT = 1000 * SCALE
MAIN = 3 * LOT
N = 500_000
SEED = 401
MODES = ("principal", "open", "stress")


@dataclass(frozen=True)
class Issue:
    code: str
    sub: str
    pay: str
    listing: str
    proceeds: int
    stress_day: str
    stress_cash: int
    weights: tuple[int, ...]

    def sale(self, mode):
        if mode == "principal":
            return self.listing, LOT
        if mode == "open":
            return self.listing, self.proceeds
        assert mode == "stress"
        return self.stress_day, self.stress_cash


def net(price):
    # Price is yuan per bond. Ten bonds at 15 bp selling friction.
    value = Decimal(price) * Decimal("9.985") * SCALE
    assert value == int(value) and value > 0
    return int(value)


def read_inputs():
    with FILES[0].open(encoding="utf-8") as f, gzip.open(FILES[1], "rt") as g:
        rows = list(csv.DictReader(f))
        blocks = json.load(g)
    prices = {r["code"]: r for r in json.loads(FILES[2].read_text())}
    with FILES[-1].open(encoding="utf-8") as f:
        extended = list(csv.DictReader(f))
    assert len(extended) == len(set(r["code"] for r in extended)) == 968
    assert all(r["sub"] < r["pay"] < r["listing"] for r in extended)
    late = {r["code"]: r for r in extended if r["sub"] >= "2022-08-01"}
    assert len(rows) == 359 and rows == sorted(rows, key=lambda r: (r["sub"], r["code"]))
    assert {r["code"] for r in rows} == set(prices) == set(late) <= set(blocks)
    issues = []
    for r in rows:
        code = r["code"]
        p, broad = prices[code], late[code]
        assert all(r[k] == broad[k] for k in ("sub", "pay", "listing"))
        assert r["sub"] == p["sub"] and r["pay"] == p["pay"] and r["sold"] == "True"
        weights = tuple(blocks[code]["starts"])
        assert min(weights) >= 0 and weights[0] > 0 and weights[-1] > 0
        assert sum(weights) == int(r["units"]) - 999
        mean = sum(i * w for i, w in enumerate(weights)) / sum(weights)
        assert abs(mean - float(r["mu"])) < 1e-12
        assert abs(float(broad["hands"]) - 1000 * int(r["wins"]) / int(r["units"])) < 1e-10
        first, second = p["days"]
        assert r["listing"] == first["date"] < second["date"]
        cash = net(r["open"])
        assert cash == net(broad["opening"]) == first["open"] * 9985
        assert abs(cash / SCALE - 1000 - float(r["cash"])) < 1e-9
        low = {"low": first, "late": second}[p["choose"]]
        issues.append(Issue(code, r["sub"], r["pay"], r["listing"], cash,
                            low["date"], low["useLow"] * 9985, weights))
    return issues, extended


def sample(issues, n, seed):
    """Retain only winners. One discrete uniform integer per account per issue."""
    rng = np.random.Generator(np.random.PCG64(seed))
    draws = {}
    for r in issues:
        u = rng.integers(sum(r.weights), size=n)
        ix = np.flatnonzero(u >= r.weights[0])
        count = np.searchsorted(np.cumsum(r.weights), u[ix], side="right")
        draws[r.code] = ix, count
    return draws


def replay(issues, draws, n, mode):
    payments, releases = defaultdict(list), defaultdict(list)
    for r in issues:
        day, amount = r.sale(mode)
        payments[r.pay].append(r.code)
        releases[day].append((r.code, amount))
    deficit = np.zeros(n, dtype=np.int64)
    peak = np.zeros_like(deficit)
    first = {}
    for date in sorted(payments.keys() | releases.keys()):
        if date in payments:
            affected = []
            for code in payments[date]:
                ix, sign = draws[code]
                deficit[ix] += LOT * sign
                affected.append(ix)
            active = affected[0] if len(affected) == 1 else np.unique(np.concatenate(affected))
            previous = peak[active]
            need = deficit[active]
            gap = need[(previous <= MAIN) & (need > MAIN)] - MAIN
            if gap.size:
                first[date] = {"count": len(gap), "meanGap": float(gap.mean() / SCALE)}
            peak[active] = np.maximum(previous, need)
        for code, cash in releases.get(date, ()):
            ix, sign = draws[code]
            deficit[ix] -= cash * sign
    assert sum(x["count"] for x in first.values()) == np.count_nonzero(peak > MAIN)
    if mode == "principal":
        assert not deficit.any()
    return peak, first


def upper(issues, mode):
    """Max over dates and over the product of each issue's lottery support."""
    def at(d):
        unpaid = loss = 0
        for r in issues:
            if r.pay <= d:
                day, cash = r.sale(mode)
                lots = len(r.weights) - 1
                if day >= d:
                    unpaid += LOT * lots
                else:
                    loss += max(0, LOT - cash) * lots
        return dict(date=d, principal=unpaid / SCALE, loss=loss / SCALE,
                    total=(unpaid + loss) / SCALE)
    return max((at(d) for d in sorted({r.pay for r in issues})), key=lambda x: x["total"])


def distribution(peak, principal):
    results = []
    for limit in range(1000, 5001, 1000):
        threshold = limit * SCALE
        breached, old = peak > threshold, principal > threshold
        p = float(breached.mean())
        gap = peak[breached] - threshold
        results.append({
            "limit": limit, "breaches": len(gap), "risk": p,
            "mcSE": math.sqrt(p * (1 - p) / len(peak)),
            "avoided": float((old & ~breached).mean()),
            "new": float((breached & ~old).mean()),
            "meanPeakGapIfShort": float(gap.mean() / SCALE) if len(gap) else None,
        })
    return results


def check_reference(summary):
    ref = json.loads(FILES[3].read_text())["base"]
    assert summary["upper"]["total"] == ref["maximum"]
    for current, exact in zip(summary["limits"], ref["summary"], strict=True):
        p = exact["risk"]
        assert current["limit"] == exact["limit"]
        se = math.sqrt(p * (1 - p) / N)
        assert abs(current["risk"] - p) < 6 * se + 1 / N
        current.update(exact357=p, differenceSE=(current["risk"] - p) / se)


def simulate(issues, draws):
    out = dict(issues=len(issues), payDays=len(set(r.pay for r in issues)))
    for mode in MODES:
        peak, first = replay(issues, draws, N, mode)
        if mode == "principal":
            principal = peak
        bound = upper(issues, mode)
        assert peak.max() / SCALE <= bound["total"]
        out[mode] = dict(
            limits=distribution(peak, principal), upper=bound,
            meanInitial=float(peak.mean() / SCALE),
            quantilesInitial={str(q): float(np.quantile(peak, q, method="inverted_cdf") / SCALE)
                              for q in (0.5, 0.95, 0.99, 0.999)},
            firstAt3000=first,
        )
    return out


def mean_bound(rows):
    """E[max D] >= max E[D]. Announced rates identify means but not path tails."""
    payments, sales = defaultdict(Decimal), defaultdict(Decimal)
    for r in rows:
        h = Decimal(r["hands"])
        assert h > 0
        payments[r["pay"]] += h * 1000
        sales[r["listing"]] += h * Decimal(net(r["opening"])) / SCALE
    need = peak = Decimal(0)
    for d in sorted(payments.keys() | sales.keys()):
        need += payments.get(d, 0)
        if need > peak:
            peak, date = need, d
        need -= sales.get(d, 0)
    active = [r for r in rows if r["pay"] <= date <= r["listing"]]
    unpaid = sum(Decimal(r["hands"]) * 1000 for r in active)
    return dict(issues=len(rows), date=date, bound=float(peak), outstanding=len(active),
                expectedPrincipal=float(unpaid), priorSalePnl=float(unpaid - peak),
                outstandingCodes=[r["code"] for r in active])


def run():
    issues, broad = read_inputs()
    draws = sample(issues, N, SEED)
    full = simulate(issues, draws)
    check_reference(full["principal"])
    annual = {y: simulate([r for r in issues if r.sub.startswith(y)], draws)
              for y in sorted({r.sub[:4] for r in issues})}
    bounds = {y: mean_bound([r for r in broad if r["sub"].startswith(y)])
              for y in sorted({r["sub"][:4] for r in broad})}
    result = {
        "metadata": {"paths": N, "seed": SEED, "money": "CNY", "probability": "fraction",
                     "sourceSha256": {str(p.relative_to(HERE.parent)): hashlib.sha256(
                         p.read_bytes()).hexdigest() for p in FILES}},
        "full": full, "annual": annual, "lowerBound": {"full": mean_bound(broad), **bounds},
    }
    (HERE / "results.json").write_text(json.dumps(result, indent=2, allow_nan=False) + "\n")


if __name__ == "__main__":
    run()
