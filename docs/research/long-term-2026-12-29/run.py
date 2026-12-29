"""L-388. Standard library only. All returns, weights and costs are fractions."""
import csv
import json
import math
import random
from hashlib import sha256
from pathlib import Path
from statistics import fmean, stdev

HERE = Path(__file__).resolve().parent
COUNTRIES = ("Australia", "Belgium", "Canada", "France", "Germany", "Italy", "Japan",
             "Netherlands", "Norway", "Spain", "Sweden", "Switzerland", "UK", "US")
MONTHS = [f"{y}-{m:02d}" for y in range(1977, 2026) for m in range(1, 13)
          if y > 1977 or m == 12]
YEARS = list(range(1981, 2026))
PERIODS = [(1981, 2025), (1981, 2002), (2003, 2025), (2015, 2025)]
ZERO = (0.0,) * len(COUNTRIES)


def read_panel():
    paths, cols = [], []
    root = HERE.parent / "defensive-trend-2026-11-26/inputs/processed"
    for country in COUNTRIES[:-1]:
        path = root / (country + ".csv")
        paths.append(path)
        with path.open() as f:
            rows = [(r["month"], float(r["equity_usd"])) for r in csv.DictReader(f)
                    if MONTHS[0] <= r["month"] <= MONTHS[-1]]
        if [m for m, _ in rows] != MONTHS:
            raise ValueError(f"Incomplete or duplicated dates: {country}")
        cols.append([v for _, v in rows])
    us = HERE.parent / "trend-1871-2026-11-26/inputs/ff-factors.json"
    paths.append(us)
    rows = [(m, (excess + rate) / 100, rate / 100)
            for m, excess, rate in json.loads(us.read_text())["rows"]
            if MONTHS[0] <= m <= MONTHS[-1]]
    if [m for m, _, _ in rows] != MONTHS:
        raise ValueError("Incomplete or duplicated dates: US")
    cols.append([r for _, r, _ in rows])
    rf = [r for _, _, r in rows]
    if any(not math.isfinite(x) or x <= -1 for col in cols + [rf] for x in col):
        raise ValueError("Invalid return")
    hashes = {str(p.relative_to(HERE.parent)): sha256(p.read_bytes()).hexdigest()
              for p in paths}
    return list(zip(*cols)), rf, hashes


def compound(xs):
    return math.prod(1 + x for x in xs) - 1


def beta(y, x):
    mx, my = fmean(x), fmean(y)
    return (sum((a - mx) * (b - my) for a, b in zip(x, y)) /
            sum((a - mx) ** 2 for a in x))


def bottom_five(values):
    picks = sorted(range(len(values)), key=lambda i: (values[i], COUNTRIES[i]))[:5]
    return tuple(0.2 if i in picks else 0.0 for i in range(len(values)))


def decision(panel, rf, january):
    # Last signal month November, execution December close, first return January.
    start, stop = january - 37, january - 1
    sample = panel[start:stop]
    if start < 0 or len(sample) != 36:
        raise ValueError("Need 36 complete months before the execution month")
    cash = rf[start:stop]
    market = [fmean(row) - rate for row, rate in zip(sample, cash)]
    reversal = [compound(col) for col in zip(*sample)]
    slopes = [beta([x - r for x, r in zip(col, cash)], market) for col in zip(*sample)]
    return {"B": (1 / len(COUNTRIES),) * len(COUNTRIES),
            "U": ZERO[:-1] + (1.0,),
            "E1": bottom_five(reversal), "E2": bottom_five(slopes)}, reversal, slopes


def step(previous, target, returns, fee):
    weights = previous if target is None else target
    traded = sum(abs(a - b) for a, b in zip(previous, weights))
    end = [w * (1 + r) for w, r in zip(weights, returns)]
    gross = sum(end)
    return (1 - fee * traded) * gross - 1, tuple(v / gross for v in end), traded


def simulate(panel, rf, fee):
    strategies = ("B", "U", "E1", "E2")
    positions = dict.fromkeys(strategies, ZERO)
    nav = dict.fromkeys(strategies, 1.0)
    monthly, signals = [], []
    for i in range(MONTHS.index("1981-01"), len(MONTHS)):
        targets = {}
        if MONTHS[i].endswith("-01"):
            targets, rev, slopes = decision(panel, rf, i)
            for j, country in enumerate(COUNTRIES):
                signals.append(dict(year=MONTHS[i][:4], first=MONTHS[i-37],
                                    last=MONTHS[i-2], trade=MONTHS[i-1], country=country,
                                    return36=rev[j], beta36=slopes[j],
                                    E1=targets["E1"][j], E2=targets["E2"][j]))
        row = dict(month=MONTHS[i], rf=rf[i])
        for key in strategies:
            ret, positions[key], traded = step(positions[key], targets.get(key), panel[i], fee)
            nav[key] *= 1 + ret
            row.update({key: ret, key + "_nav": nav[key], key + "_traded": traded})
        monthly.append(row)
    return monthly, signals


def drawdown(xs):
    nav = peak = 1.0
    worst = 0.0
    for x in xs:
        nav *= 1 + x
        peak = max(nav, peak)
        worst = max(worst, 1 - nav / peak)
    return worst


def metrics(rows, key):
    xs = [r[key] for r in rows]
    excess = [r[key] - r["rf"] for r in rows]
    base = [r["B"] - r["rf"] for r in rows]
    return dict(cagr=math.prod(1 + x for x in xs) ** (12 / len(xs)) - 1,
                mdd=drawdown(xs), vol=stdev(xs) * math.sqrt(12),
                sharpe=fmean(excess) / stdev(excess) * math.sqrt(12),
                beta=beta(excess, base),
                traded=12 * fmean(r[key + "_traded"] for r in rows))


def annual(rows):
    return [dict(year=y, **{k: compound(r[k] for r in rows[i*12:(i+1)*12])
                            for k in ("B", "U", "E1", "E2")})
            for i, y in enumerate(YEARS)]


def diagnostics(returns, rows, key):
    # Each draw resamples whole calendar years from both strategies together.
    base = [math.log1p(r["B"]) for r in returns]
    alt = [math.log1p(r[key]) for r in returns]
    n = len(base)

    def difference(ids):
        return math.exp(fmean(alt[i] for i in ids)) - math.exp(fmean(base[i] for i in ids))

    best = max(range(n), key=lambda i: alt[i] - base[i])
    wins = sum(difference(range(i, i+5)) > 0 for i in range(n-4))
    rng = random.Random(388)
    draws = []
    for _ in range(10000):
        ids = []
        for _ in range(n // 3):
            start = rng.randrange(n)
            ids.extend((start + j) % n for j in range(3))
        draws.append(difference(ids))
    draws.sort()
    windows = [rows[i:i+60] for i in range(len(rows) - 59)]
    monthly_wins = sum(compound(r[key] for r in w) > compound(r["B"] for r in w)
                       for w in windows)
    return dict(rolling5_wins=wins, rolling5_n=n-4, best_year=returns[best]["year"],
                rolling60_wins=monthly_wins, rolling60_n=len(windows),
                ex_best_delta=difference([i for i in range(n) if i != best]),
                interval=[draws[249], draws[9749]])


def summary(rows):
    result = {}
    for start, end in PERIODS:
        sample = [r for r in rows if start <= int(r["month"][:4]) <= end]
        stats = {k: metrics(sample, k) for k in ("B", "U", "E1", "E2")}
        for m in stats.values():
            m["delta"] = m["cagr"] - stats["B"]["cagr"]
            m["score"] = m["delta"] + stats["B"]["mdd"] - m["mdd"]
        result[f"{start}-{end}"] = stats
    return result


def public_rows(rows):
    # Keep portfolio results and selection weights. Individual inputs stay in memory.
    return [{k: v for k, v in row.items()
             if k not in {"rf", "U", "return36", "beta36", "local12"} and not k.startswith("U_")}
            for row in rows]


def write_csv(name, rows):
    rows = public_rows(rows)
    with (HERE / name).open("w", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=list(rows[0]), lineterminator="\n")
        writer.writeheader()
        for row in rows:
            writer.writerow({k: round(v, 12) if isinstance(v, float) else v
                             for k, v in row.items()})


def main():
    panel, rf, hashes = read_panel()
    rows, signals = simulate(panel, rf, 0.001)
    stress, _ = simulate(panel, rf, 0.003)
    yearly = annual(rows)
    write_csv("monthly.csv", rows)
    write_csv("signals.csv", signals)
    write_csv("annual.csv", yearly)
    report = dict(sha256=hashes, main=summary(rows), stress=summary(stress),
                  diagnostics={k: diagnostics(yearly, rows, k) for k in ("E1", "E2")})
    (HERE / "summary.json").write_text(json.dumps(report, indent=2) + "\n")


if __name__ == "__main__":
    main()
