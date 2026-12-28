"""Matched exposure and conditional schedule diagnostics, L-370."""

import csv
import gzip
import hashlib
import io
import json
from bisect import bisect_right
from pathlib import Path
from random import Random

import numpy as np

HERE = Path(__file__).resolve().parent
SRC = HERE.parent / "short-term-qdii-inventory-2026-12-28"
N = 9999
UNIT = 10_000_000


class Calendar:
    """Count feasible suffixes. Unrank one whole schedule, never weight starts equally."""

    def __init__(self, lo, hi, durations, sell, buy):
        self.lo = lo
        self.hi = hi
        self.lengths = durations
        n = hi - lo + 1
        suffix = [1] * (n + 1)
        self.tables = []
        for length in reversed(durations):
            counts = [0] * (n + 1)
            for i in reversed(range(n)):
                j = i + length
                counts[i] = counts[i + 1]
                if j < n and sell[lo + i] and buy[lo + j]:
                    counts[i] += suffix[j + 1]
            self.tables.append([-x for x in counts])
            suffix = counts
        self.tables.reverse()
        self.count = suffix[0]
        if not self.count:
            raise ValueError("No admissible schedule")

    def unrank(self, k):
        if not 0 <= k < self.count:
            raise IndexError(k)
        start = 0
        path = []
        for length, neg in zip(self.lengths, self.tables, strict=True):
            target = neg[start] + k
            i = bisect_right(neg, target, lo=start) - 1
            k = target - neg[i]
            path.append((self.lo + i, self.lo + i + length))
            start = i + length + 1
        assert k == 0
        return path


def slots(years, trades, sell, buy):
    fixed = [(i, j) for i, j in trades if years[i] != years[j]]
    pools = {}
    for y in sorted(set(years)):
        indices = [
            i
            for i, v in enumerate(years)
            if v == y and i and not any(a <= i <= b for a, b in fixed)
        ]
        if not indices:
            continue
        assert indices[-1] - indices[0] + 1 == len(indices)
        lengths = [j - i for i, j in trades if years[i] == years[j] == y]
        pools[y] = Calendar(indices[0], indices[-1], lengths, sell, buy)
    return fixed, pools


def paths(code, years, trades, sell, buy):
    rng = Random(370 + int(code))
    fixed, pools = slots(years, trades, sell, buy)
    schedules = [trades]
    for _ in range(N):
        schedule = fixed.copy()
        for pool in pools.values():
            schedule.extend(pool.unrank(rng.randrange(pool.count)))
        schedules.append(sorted(schedule))
    return np.array(schedules, dtype=np.int16), {
        y: str(p.count) for y, p in pools.items()
    }


def replay(prices, schedules, actual):
    """Simulate 10,000 self-financing accounts together, including the known path."""
    n = len(schedules)
    assert np.all(schedules[:, 1:, 0] > schedules[:, :-1, 1])
    assert np.all(schedules[:, :, 1] > schedules[:, :, 0])
    moves = np.zeros((len(prices), n), dtype=np.int8)
    for leg, side in enumerate([-1, 1]):
        moves[schedules[:, :, leg], np.arange(n)[:, None]] = side
    lots = np.full(n, 100000 * UNIT // (int(prices[0]) * 100 * 10000), dtype=np.int64)
    cash = 100000 * UNIT - lots * int(prices[0]) * 100 * 10000
    peak = np.full(n, 100000 * UNIT, dtype=np.int64)
    draw = np.zeros(n)
    for i, px in enumerate(prices):
        lot = int(px) * 100
        sells = moves[i] == -1
        buys = moves[i] == 1
        cash[sells] += lots[sells] * (lot * 9990)
        lots[sells] = 0
        lots[buys] = cash[buys] // (lot * 10010)
        cash[buys] %= lot * 10010
        wealth = cash + lots * (lot * 10000)
        assert int(wealth[0]) == round(actual[i] * UNIT)
        peak = np.maximum(peak, wealth)
        draw = np.minimum(draw, wealth / peak - 1)
    assert np.all(lots > 0)
    return wealth / UNIT, draw * 100


def metrics(values):
    return {
        "end": float(values[-1]),
        "dd": float(100 * (values / np.maximum.accumulate(values) - 1).min()),
    }


def track(weights, returns):
    return np.r_[100000.0, 100000 * np.cumprod(1 + weights * returns)]


def controls(price, units, actual, hold, years):
    r = price[1:] / price[:-1] - 1
    w = price[:-1] * units[:-1] / 1000 / actual[:-1]
    assert min(w) >= 0 and max(w) <= 1 + 1e-12
    constant = track(w.mean(), r)
    yr = np.array(years[1:])
    mix = {y: float(w[yr == y].mean()) for y in sorted(set(yr))}
    annual = track(np.array([mix[y] for y in yr]), r)
    before_fee = track(w, r)
    full = {"hold": hold, "constant": constant, "annual": annual, "active": actual}
    timing = np.diff(np.log(before_fee / annual)) * 100
    cost = np.diff(np.log(actual / before_fee)) * 100
    assert np.max(cost) < 1e-8

    def contribution(mask):
        gain = float(timing[mask].sum())
        fee = float(cost[mask].sum())
        return {
            "weight": 100 * float(w[mask].mean()),
            "timing": gain,
            "cost": fee,
            "net": gain + fee,
        }

    per_year = {y: contribution(yr == y) for y in mix}
    total = contribution(np.ones(len(w), dtype=bool))
    assert abs(total["net"] - 100 * np.log(actual[-1] / annual[-1])) < 1e-8
    best = max(per_year, key=lambda y: per_year[y]["net"])
    result = {
        "accounts": {k: metrics(v) for k, v in full.items()},
        "years": per_year,
        "total": total,
        "best": str(best),
        "withoutBest": float(
            100 * np.expm1((total["net"] - per_year[best]["net"]) / 100)
        ),
    }
    return result, full


def summarize(wealth, dd):
    win = wealth[1:] >= wealth[0]
    safer = dd[1:] >= dd[0] - 1e-10
    return {
        "terminal": np.percentile(wealth[1:], [5, 50, 95]).tolist(),
        "drawdown": np.percentile(dd[1:], [5, 50, 95]).tolist(),
        "win": int(win.sum()),
        "safer": int(safer.sum()),
        "both": int((win & safer).sum()),
    }


def run():
    with (SRC / "daily.csv").open() as f:
        data = list(csv.DictReader(f))
    raw = json.loads((SRC / "trades.json").read_text())
    previous = json.loads((SRC / "results.json").read_text())
    output = {}
    daily = []
    with io.StringIO() as file:
        writer = csv.writer(file, lineterminator="\n")
        writer.writerow(["code", "draw", "end", "dd", "saleIndices"])
        for code, v in raw.items():
            rows = [r for r in data if r["code"] == code]
            days = [r["day"] for r in rows]
            years = [d[:4] for d in days]
            pos = {day: i for i, day in enumerate(days)}
            trades = [(pos[t["sell"]], pos[t["buy"]]) for t in v["main"]]

            def column(k, kind=int, rows=rows):
                return np.array([kind(t[k]) for t in rows])

            sell, buy = column("sell"), column("buy")
            price = column("close")
            assert price[0] > 0
            for j in np.where(price == 0)[0]:
                price[j] = price[j - 1]
            actual = column("wealth", float)
            s, accounts = controls(
                price, column("units"), actual, column("hold", float), years
            )
            for i, d in enumerate(days):
                daily.append([code, d, *[f"{a[i]:.7f}" for a in accounts.values()]])
            batch, sizes = paths(code, years, trades, sell, buy)
            assert sell[batch[:, :, 0]].all() and buy[batch[:, :, 1]].all()
            assert np.all(np.diff(batch, axis=2) == np.diff(batch[0], axis=1))
            for leg in [0, 1]:
                y = np.array(years)[batch[:, :, leg]]
                assert np.all(y == y[0])
            wealth, dd = replay(price, batch, actual)
            base = previous[code]["cases"]["main"]
            assert abs(base["dd"] - dd[0]) < 1e-8 and base["wealth"] == wealth[0]
            s.update(
                trades=len(trades),
                cashDays=base["cashDays"],
                cross=sum(years[a] != years[b] for a, b in trades),
                counts=sizes,
                random=summarize(wealth, dd),
            )
            output[code] = s
            for k in range(1, N + 1):
                writer.writerow(
                    [
                        code,
                        k,
                        f"{wealth[k]:.7f}",
                        f"{dd[k]:.12f}",
                        " ".join(map(str, batch[k, :, 0].tolist())),
                    ]
                )
            print(code, s["total"], s["random"], flush=True)
        (HERE / "draws.csv.gz").write_bytes(
            gzip.compress(file.getvalue().encode(), compresslevel=6, mtime=0)
        )
    with (HERE / "daily.csv").open("w", newline="") as file:
        writer = csv.writer(file, lineterminator="\n")
        writer.writerow(["code", "day", "hold", "constant", "annual", "active"])
        writer.writerows(daily)
    hashes = {
        p: hashlib.sha256((SRC / p).read_bytes()).hexdigest()
        for p in ("daily.csv", "trades.json", "results.json")
    }
    for name, obj in [("inputs", hashes), ("results", output)]:
        (HERE / f"{name}.json").write_text(
            json.dumps(obj, indent=2, allow_nan=False) + "\n"
        )


if __name__ == "__main__":
    run()
