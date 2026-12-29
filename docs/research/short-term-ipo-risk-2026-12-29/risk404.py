"""L-404. Joint subscription payments and personal concentration on frozen L-362 IPOs."""
import gzip
import json
import math
from datetime import date
from decimal import Decimal
from hashlib import sha256
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent
INPUTS = ROOT.with_name("short-term-ipo-2026-12-28")
N, SEED = 500_000, 404
SCALE = 400 * 18250  # Integer yuan prices per lot, fee 1/400, interest 1/18250 per day.
LIMITS = [10_000, 50_000, 100_000]
MODES = ("open", "low", "free")


def gross(price):
    value = Decimal(str(price)) * 500
    assert value == int(value)
    return int(value)


def gain(face, sale, days):
    return ((sale - face) * SCALE - max(5 * SCALE, sale * (SCALE // 400))
            - face * days * (SCALE // 18250))


def load():
    with gzip.open(INPUTS / "issues.json.gz") as f:
        rows = json.load(f)
    assert len({r["code"] for r in rows}) == len(rows) == 1074
    for r in rows:
        start = "2019-07-22" if r["board"] == "K" else "2020-08-24"
        assert start <= r["listed"] <= "2023-10-31"
        assert r["sub"] < r["pay"] < r["listed"]
        assert (date.fromisoformat(r["listed"]) - date.fromisoformat(r["pay"])).days == r["days"]
        w = r["masses"]
        assert 1 <= r["width"] <= 20 and sum(w) == r["total"] - r["width"] + 1
        assert w[0] and min(w) >= 0 and w[-1] > 0
        r["p"] = [v / sum(w) for v in w]
        r["meanLots"] = sum(k * p for k, p in enumerate(r["p"]))
        assert abs(r["meanLots"] - r["byStart"]) < 1e-13
        r["face"] = gross(r["price"])
        r["g"] = {m: gain(r["face"], gross(r["low" if m == "low" else "op"]), r["days"])
                  for m in MODES}
        assert abs(r["profit"] - r["g"]["open"] / SCALE) < 1e-7
        assert r["g"]["open"] >= r["g"]["low"]
    return sorted(rows, key=lambda r: (r["sub"], r["code"]))


def lottery(rows, n=N, seed=SEED):
    rng = np.random.Generator(np.random.PCG64(seed))
    result = {}
    for r in rows:
        w = r["masses"]
        u = rng.integers(sum(w), size=n)
        ix = np.flatnonzero(u >= w[0])
        lots = np.searchsorted(np.cumsum(w), u[ix], side="right")
        result[r["code"]] = ix, lots
    return result


def group_totals(rows, mode):
    """Coefficients of issuer-count probabilities and probability-weighted total P&L."""
    cost = 0 if mode == "free" else len(rows)
    p = np.array([1., 0., 0., 0.])
    values = -cost * p
    for r in rows:
        miss = r["p"][0]
        hit = sum(r["p"][1:])
        new = r["meanLots"] * r["g"][mode] / SCALE
        # Terms of order three or higher are pooled in the last bucket.
        values = values * miss + np.bincount(
            [1, 2, 3, 3], weights=values * hit + p * new, minlength=4)
        p = p * miss + np.bincount([1, 2, 3, 3], weights=p * hit, minlength=4)
    assert abs(p.sum() - 1) < 1e-10
    return p.tolist(), values.tolist()


def lot_distribution(rows):
    p = np.array([1.])
    for r in rows:
        p = np.convolve(p, r["p"])
    assert abs(p.sum() - 1) < 1e-10
    return [*p[:3].tolist(), float(p[3:].sum())]


def quantiles(values, weights):
    order = np.argsort(values)
    cum = np.cumsum(np.asarray(weights)[order])
    ix = np.searchsorted(cum, cum[-1] * np.array([.05, .5, .95]))
    return np.asarray(values)[order][ix].tolist()


def single(rows, mode):
    """Enumerate exactly one winning issuer, including all its multi-lot outcomes."""
    all_miss = math.prod(r["p"][0] for r in rows)
    cost = 0 if mode == "free" else len(rows) * SCALE
    weights, pnl, payments, lots = [], [], [], []
    for r in rows:
        for k, w in enumerate(r["p"][1:], 1):
            if w:
                weights.append(all_miss * w / r["p"][0])
                pnl.append((k * r["g"][mode] - cost) / SCALE)
                payments.append(k * r["face"])
                lots.append(k)
    prob = math.fsum(weights)
    conditional = np.array(weights) / prob
    return dict(
        prob=prob, netQuantiles=quantiles(pnl, weights), payQuantiles=quantiles(payments, weights),
        loss=float(conditional[np.array(pnl) < 0].sum()), mean=float(conditional @ pnl),
        multi=float(conditional[np.array(lots) > 1].sum()),
    )


def exact_bill(rows, limit):
    """Probability of at least one qualifying individual bill, not cumulative exposure."""
    rates = {k: [] for k in ("prob", "below", "negative")}
    for r in rows:
        tail = sum(p for k, p in enumerate(r["p"]) if k * r["face"] > limit)
        rates["prob"].append(tail)
        if r["op"] < r["price"]:
            rates["below"].append(tail)
        if r["g"]["open"] < 0:
            rates["negative"].append(tail)
    return {k: -math.expm1(math.fsum(math.log1p(-v) for v in values))
            for k, values in rates.items()}


def account(rows, draws, n):
    count = np.zeros(n, dtype=np.int32)
    lots = np.zeros_like(count)
    largest = np.zeros_like(count)
    pnl = {m: np.zeros(n, dtype=np.int64) for m in ("open", "low")}
    best = {m: np.zeros_like(v) for m, v in pnl.items()}
    for r in rows:
        ix, wins = draws[r["code"]]
        count[ix] += 1
        lots[ix] += wins
        largest[ix] = np.maximum(largest[ix], r["face"] * wins)
        for m in pnl:
            amount = wins * r["g"][m]
            pnl[m][ix] += amount
            best[m][ix] = np.maximum(best[m][ix], amount)
    pnl["free"] = pnl["open"].copy()
    best["free"] = best["open"]
    for m in ("open", "low"):
        pnl[m] -= len(rows) * SCALE
    return count, lots, largest, pnl, best


def proportion(flag, select):
    denom = int(select.sum())
    return float((flag & select).sum() / denom) if denom else None


def within(sample, exact, n):
    assert abs(sample - exact) <= 6 * math.sqrt(exact * (1 - exact) / n) + 1 / n


def summarize(rows, draws, ref):
    count, lots, largest, pnl, best = account(rows, draws, N)
    assert ref["n"] == len(rows)
    lot_probs = lot_distribution(rows)
    for k, prob in enumerate(lot_probs):
        within(float((np.minimum(lots, 3) == k).mean()), prob, N)
    modes = {}
    for mode in MODES:
        p, contributions = group_totals(rows, mode)
        one = single(rows, mode)
        assert abs(one["prob"] - p[1]) < 1e-11
        assert abs(contributions[1] - one["mean"] * p[1]) < 1e-7
        gain_paths = pnl[mode]
        profit = gain_paths > 0
        erased = gain_paths <= best[mode]
        groups = []
        for k in range(4):
            mask = count == k if k < 3 else count >= 3
            observed = gain_paths[mask]
            within(len(observed) / N, p[k], N)
            loss = float((observed < 0).mean())
            median = float(np.quantile(observed, .5, method="inverted_cdf") / SCALE)
            if k == 1:
                within(loss, one["loss"], len(observed))
                loss = one["loss"]
                median = one["netQuantiles"][1]
            groups.append(dict(prob=p[k], contribution=contributions[k],
                               mean=contributions[k] / p[k], loss=loss, median=median,
                               simulated=len(observed)))
        expected = sum(contributions)
        published = sum(r["net"][mode] for r in rows)
        assert abs(published - ref["net"][mode]) < 1e-6
        assert abs(expected - gain_paths.mean() / SCALE) <= 6 * gain_paths.std() / SCALE / math.sqrt(N)
        if mode == "open":
            assert abs(expected - ref["start"]) < 1e-6 and abs(p[0] - ref["zero"]) < 1e-10
        modes[mode] = dict(
            groups=groups, single=one, expected=expected, published=published,
            loss=float((gain_paths < 0).mean()), median=float(np.median(gain_paths) / SCALE),
            profitable=int(profit.sum()), profitableMulti=int((profit & (count >= 2)).sum()),
            dependence=proportion(erased, profit),
            dependenceMulti=proportion(erased, profit & (count >= 2)),
        )
    bills = []
    for threshold in LIMITS:
        high = largest > threshold
        exact = exact_bill(rows, threshold)
        within(float(high.mean()), exact["prob"], N)
        bills.append(dict(limit=threshold, **exact, simulated=int(high.sum()),
                          accountLoss=proportion(pnl["open"] < 0, high)))
    return dict(n=len(rows), lotProbs=lot_probs, modes=modes, bills=bills)


def run():
    rows = load()
    with gzip.open(INPUTS / "results.json.gz") as f:
        prior = json.load(f)
    result = {"metadata": {
        "paths": N, "seed": SEED, "probability": "fraction", "money": "CNY",
        "groups": ["0", "1", "2", "3+"], "quantiles": [.05, .5, .95],
        "sourceSha256": {name: sha256((INPUTS / name).read_bytes()).hexdigest()
                         for name in ["issues.json.gz", "results.json.gz"]},
    }}
    draws = lottery(rows)
    for board in ("K", "C"):
        sub = [r for r in rows if r["board"] == board]
        ref = prior[board + "A"]
        result[board] = {
            "full": summarize(sub, draws, ref),
            "since": summarize([r for r in sub if r["sub"] >= "2022"], draws, ref["since"]),
            **{y: summarize([r for r in sub if r["sub"].startswith(y)], draws, year_ref)
               for y, year_ref in ref["years"].items()},
        }
    (ROOT / "results.json").write_text(json.dumps(result, indent=2, allow_nan=False) + "\n")


if __name__ == "__main__":
    run()
