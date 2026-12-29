"""Offline semiannual dividend-point study. All returns are decimal fractions."""
from __future__ import annotations

import gzip
import hashlib
import json
import math
import statistics as stats
from dataclasses import dataclass
from datetime import date
from pathlib import Path

HERE = Path(__file__).resolve().parent
INPUTS = {
    "etf-rotation-cn-2026-11-30": "f4b84995f7f69732755daabf124c7440f3f31370bb449f9943231bad7e850820",
    "rotation-generalize-2026-11-30": "cadbcc8ec693bc6a933e0f0dae6347375829dc0f030e1ff42ca2d38b4835787d",
}
BASE = (.30, .30, .40)
TRADE = (.001, .001, .0005)
CARRY = (.005, .005, .003)
LEGS = ("csi_H00300", "csi_H00922", "em_000012")


def load():
    prices = {}
    for folder, sha in INPUTS.items():
        blob = (HERE.parent / folder / "inputs.json.gz").read_bytes()
        if hashlib.sha256(blob).hexdigest() != sha:
            raise ValueError(f"input hash mismatch in {folder}")
        raw = json.loads(gzip.decompress(blob))
        keys = ("csi_H00922",) if folder.startswith("rotation") else (
            "csi_000300", "csi_H00300", "csi_000922", "em_000012")
        for key in keys:
            rows = [(date.fromisoformat(d), x) for d, x in raw[key]
                    if "2004-12-31" <= d <= "2026-07-31" and d != "2018-06-18"]
            if len(rows) != 5241 or any(not (x > 0 and math.isfinite(x)) for _, x in rows):
                raise ValueError(f"invalid series {key}")
            dates = [d for d, _ in rows]
            if dates != sorted(set(dates)) or prices and dates != calendar:
                raise ValueError(f"unexpected dates in {key}")
            calendar = dates
            prices[key] = [x for _, x in rows]
    return calendar, prices


def points(p, t):
    return [0.] + [p[i-1] * (1 - (p[i] / p[i-1]) / (t[i] / t[i-1]))
                   for i in range(1, len(p))]


def growth(series, starts, i):
    # Starts are the first January / July sessions, exclusive at the right end.
    prior = math.fsum(series[starts[i-4]:starts[i-2]])
    if prior <= 0:
        raise ValueError("Nonpositive prior dividend points")
    return math.fsum(series[starts[i-2]:starts[i]]) / prior - 1


def targets(a, b):
    e1 = (.6, 0., .4) if a > b else (0., .6, .4) if a < b else BASE
    u, v = .3 * (a >= 0), .3 * (b >= 0)
    return e1, (u, v, 1 - u - v)


def prepare(dates, prices):
    starts = [i for i, d in enumerate(dates) if i and d.month in (1, 7)
              and d.month != dates[i-1].month]
    assert len(starts) == 44
    series, checks = [], {}
    for code in ("300", "922"):
        q = points(prices["csi_000" + code], prices["csi_H00" + code])
        series.append(q)
        checks[code] = {
            "annualPoints": {y: math.fsum(v for d, v in zip(dates, q) if d.year == y)
                             for y in range(2005, 2026)},
            "belowMinus003": {str(d): v for d, v in zip(dates, q) if v < -.03},
        }
    decisions = []
    for i in range(4, len(starts)-1):
        a, b = (growth(q, starts, i) for q in series)
        e1, e2 = targets(a, b)
        s = starts[i]
        decisions.append(dict(signal=str(dates[s-1]), trade=str(dates[s]),
                              through=str(dates[starts[i+1]]), growth300=a,
                              growth922=b, E1=e1, E2=e2))
    weights = {"B": [BASE]*39, "H": [(1., 0., 0.)]*39}
    for j in "12":
        w = weights["E"+j] = [row["E"+j] for row in decisions]
        weights["K"+j] = [tuple(map(stats.fmean, zip(*w)))]*39
    return starts[4:], weights, checks, decisions


def rebalance(old, target, rates, initial=False):
    """Solve post-trade wealth by contraction. Initial cash is fee-free."""
    before = 1. if initial else sum(old)
    wealth = before
    for _ in range(12):
        amounts = tuple(abs(w*wealth - a) for w, a in zip(target, old))
        net = before - sum(c*x for c, x in zip(rates, amounts))
        if abs(net-wealth) < 1e-15 * before:
            return tuple(net*w for w in target), net/before, sum(amounts)/before
        wealth = net
    raise ArithmeticError("rebalance convergence")


@dataclass(frozen=True)
class Event:
    day: date
    days: int
    factor: float
    turn: float = 0.


def simulate(dates, prices, starts, weights, cost=1, lag=0):
    """One self-financing book, split by holding period; fees belong to new block."""
    rates = tuple(c*cost for c in TRADE)
    old = (0., 0., 0.)
    blocks = []
    for j, w in enumerate(weights):
        start, end = starts[j]+lag, starts[j+1]+lag
        old, ratio, turn = rebalance(old, w, rates, initial=j == 0)
        block = [Event(dates[start], 0, ratio, turn)]
        for k in range(start+1, end+1):
            days = (dates[k] - dates[k-1]).days
            before = sum(old)
            old = tuple(a * (prices[key][k]/prices[key][k-1]) * (1-c*cost)**(days/365.25)
                        for a, key, c in zip(old, LEGS, CARRY))
            block.append(Event(dates[k], days, sum(old)/before))
        blocks.append(block)
    fee = sum(a*c for a, c in zip(old, rates)) / sum(old)
    blocks[-1].append(Event(dates[end], 0, 1-fee, 1.))
    return blocks


def summarize(events):
    # Merge trade and valuation events at the same close before measuring daily risk.
    daily = {}
    days = turn = 0
    for e in events:
        daily[e.day] = daily.get(e.day, 1.) * e.factor
        days += e.days
        turn += e.turn
    nav = peak = 1.
    mdd = 0.
    for x in daily.values():
        nav *= x
        peak = max(nav, peak)
        mdd = min(mdd, nav/peak - 1)
    ret = [x-1 for x in daily.values()]
    sigma = stats.stdev(ret)
    return dict(cagr=nav**(365.25/days) - 1, mdd=mdd, wealth=nav,
                sharpe=stats.fmean(ret)/sigma * math.sqrt(252) if sigma else None,
                turnover=turn*365.25/days)


def window(books, ids):
    subset = [books["B"][i] for i in ids]
    out = dict(start=str(subset[0][0].day), end=str(subset[-1][-1].day), periods=len(ids))
    for key, book in books.items():
        out[key] = summarize(e for i in ids for e in book[i])
    return out


def score(win, key, base="B"):
    return sum(win[key][k]-win[base][k] for k in ("cagr", "mdd"))


def holm(pvals):
    result = {}
    level = 0.
    for i, name in enumerate(sorted(pvals, key=pvals.get)):
        level = min(1., max(level, pvals[name]*(len(pvals)-i)))
        result[name] = level
    return result


def study():
    dates, prices = load()
    starts, weights, checks, decisions = prepare(dates, prices)
    n = len(decisions)
    all_ids = range(n)

    def books(**options):
        return {key: simulate(dates, prices, starts, w, **options) for key, w in weights.items()}

    paths = books()
    windows = {key: window(paths, ids) for key, ids in {
        "full": all_ids, "first": range(20), "second": range(20, n),
        "postLaunch": range(7, n), "recent": range(26, n)}.items()}
    windows["doubleCost"] = window(books(cost=2), all_ids)
    windows["late"] = window(books(lag=5), all_ids)
    annual = {}
    for y in range(2007, 2027):
        annual[y] = {k: math.prod(e.factor for block in path for e in block
                                  if e.day.year == y) - 1 for k, path in paths.items()}
    for i, row in enumerate(decisions):
        row["returns"] = {k: math.prod(e.factor for e in path[i])-1 for k, path in paths.items()}

    tests = {}
    full = windows["full"]
    for j in "12":
        key, control = "E"+j, "K"+j
        best = max(all_ids, key=lambda i: math.log1p(decisions[i]["returns"][key])
                   - math.log1p(decisions[i]["returns"]["B"]))
        drop = "dropBest"+j
        windows[drop] = window(paths, [i for i in all_ids if i != best])
        windows[drop]["excludedTrade"] = decisions[best]["trade"]
        scores = {k: score(windows[k], key) for k in
                  ("full", "first", "second", "doubleCost", "late", drop)}
        scores[control] = score(full, key, control)
        w = weights[key]
        shifts = []
        for s in all_ids:
            path = simulate(dates, prices, starts, w[s:]+w[:s])
            stats_s = summarize(e for block in path for e in block)
            shifts.append(score({key: stats_s, "B": full["B"]}, key))
        assert shifts[0] == scores["full"]
        tests[key] = dict(scores=scores, shiftedScores=shifts,
                          p=sum(x >= shifts[0] - 1e-12 for x in shifts)/n,
                          incomeFloor=full[key]["cagr"] >= full["B"]["cagr"]-.01,
                          meanTarget=weights[control][0])
    for key, p in holm({k: t["p"] for k, t in tests.items()}).items():
        t = tests[key]
        t["holm"] = p
        t["watch"] = min(t["scores"].values()) > 0 and t["incomeFloor"] and p <= .10
    return dict(id="L-389", units="decimal; signed MDD; annual two-way turnover",
                order=LEGS, windows=windows, tests=tests, annual=annual, decisions=decisions,
                checks=checks, sources=INPUTS)


if __name__ == "__main__":
    result = study()
    (HERE/"results.json").write_text(json.dumps(result, indent=2, allow_nan=False)+"\n", encoding="utf-8")
    for key, w in result["windows"].items():
        print(key, w["start"], w["end"], w.get("excludedTrade", ""),
              " ".join(f"{k} {w[k]['cagr']:.2%}/{w[k]['mdd']:.2%}" for k in ("B","E1","E2","K1","K2","H")))
    for key, t in result["tests"].items():
        print(key, {k: v for k, v in t.items() if k != "shiftedScores"})
