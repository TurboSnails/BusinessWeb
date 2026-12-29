"""L-405. All percentages in the outputs are fractions. Standard library only."""
import csv
import json
import math
import random
from hashlib import sha256
from pathlib import Path
from statistics import fmean, stdev

HERE = Path(__file__).resolve().parent
YEARS = range(1963, 2026)
KEYS = ("B", "S", "E1", "E2")
PERIODS = ((1963, 2025), (1963, 1993), (1994, 2025), (2019, 2025))
HASH = {"curve.csv": "907e29aadc6b74029d1448e660b9eed18d148fddf0ad2bded8016327cc164ffd",
        "ff-factors.json": "018909a848fe11e6439f7799e2b4d989783f92b763de06d8191be288a2a629e8"}


def inputs():
    curve = HERE / "curve.csv"
    stocks = HERE.parent / "trend-1871-2026-11-26/inputs/ff-factors.json"
    for path in (curve, stocks):
        if sha256(path.read_bytes()).hexdigest() != HASH[path.name]:
            raise ValueError(f"Input changed: {path.name}")
    with curve.open() as f:
        rates = {r[0][:7]: tuple(float(x)/100 for x in r[1:]) for r in list(csv.reader(f))[1:]}
    returns = {m: ((excess + rf)/100, rf/100)
               for m, excess, rf in json.loads(stocks.read_text())["rows"]
               if "1963-01" <= m <= "2025-12"}
    months = [f"{y}-{m:02d}" for y in YEARS for m in range(1, 13)]
    if list(rates) != ["1962-11", "1962-12"] + months or list(returns) != months:
        raise ValueError("Missing observations")
    return rates, returns


def interpolate(curve, months_left):
    y1, y3, y5 = curve
    if months_left <= 12:
        return y1
    if months_left <= 36:
        return y1 + (y3-y1) * (months_left-12)/24
    return y3 + (y5-y3) * (months_left-36)/24


def price(coupon, rate, months_left):
    """Dirty price per unit face after any coupon paid today, including principal at maturity."""
    discount = 1 + rate/2
    future_coupons = range(months_left, 0, -6)
    return (discount**(-months_left/6) +
            coupon/2 * sum(discount**(-t/6) for t in future_coupons))


def choose(curve):
    y1, y3, y5 = curve
    roll = price(y5, (y3+y5)/2, 48) - 1
    # Numerical noise from discounting a par bond must not break ties.
    extra = y5-y1+roll
    return dict(B=5, S=1, E1=5 if y5 > y1 else 1, E2=5 if extra > 1e-12 else 1), roll


def transaction(stock, old_bond, multiplier):
    # Previous coupons and matured principal are cash, not sales.
    return multiplier * (0.001 * abs(0.6-stock) + 0.0005 * (0.4+old_bond))


def simulate(rates, returns, multiplier=1):
    carry = dict.fromkeys(KEYS, (0.0, 0.0))
    rows, signals = [], []
    for year in YEARS:
        signal = f"{year-1}-11"
        terms, roll = choose(rates[signal])
        spread = rates[signal][2] - rates[signal][0]
        signals.append(dict(year=year, signal=signal, spread=round(spread, 12),
                            roll=round(roll, 12), E1=terms["E1"], E2=terms["E2"]))
        fees = {k: transaction(*carry[k], multiplier) for k in KEYS}
        opening = rates[f"{year-1}-12"]
        coupons = {1: opening[0], 5: opening[2]}
        stock = 0.6
        previous = dict.fromkeys(KEYS, 1.0)
        for m in range(1, 13):
            month = f"{year}-{m:02d}"
            market, rf = returns[month]
            stock *= (1 + market) * (1-0.0003/12)
            r = dict(month=month, rf=rf)
            for k in KEYS:
                term = terms[k]
                left = 12*term - m
                bond = 0.4 * price(coupons[term], interpolate(rates[month], left), left)
                cash = 0.4 * coupons[term]/2 * (m//6)
                value = stock + bond + cash
                r[k] = value/previous[k] * (1-fees[k] if m == 1 else 1) - 1
                previous[k] = value
                if m == 12:
                    carry[k] = (stock/value, bond/value if left else 0)
            rows.append(r)
    return rows, signals


def drawdown(xs):
    nav = peak = 1
    worst = 0
    for x in xs:
        nav *= 1+x
        peak = max(peak, nav)
        worst = max(worst, 1-nav/peak)
    return worst


def metrics(rows, key):
    xs = [r[key] for r in rows]
    excess = [r[key]-r["rf"] for r in rows]
    return dict(cagr=math.prod(1+x for x in xs)**(12/len(xs))-1,
                vol=stdev(xs)*math.sqrt(12), mdd=drawdown(xs),
                sharpe=fmean(excess)/stdev(excess)*math.sqrt(12))


def summary(rows):
    report = {}
    for start, end in PERIODS:
        sample = [r for r in rows if start <= int(r["month"][:4]) <= end]
        stats = {k: metrics(sample, k) for k in KEYS}
        for s in stats.values():
            s["delta"] = s["cagr"] - stats["B"]["cagr"]
            s["mdd_change"] = s["mdd"] - stats["B"]["mdd"]
        report[f"{start}-01:{end}-12"] = stats
    return report


def diagnostics(rows, signals, key):
    years = [{k: sum(math.log1p(r[k]) for r in rows[i:i+12]) for k in ("B", key)}
             for i in range(0, len(rows), 12)]
    n = len(years)
    best = max(range(n), key=lambda i: years[i][key] - years[i]["B"])
    short = [i for i in range(n) if signals[i][key] == 1]

    def delta(ids):
        return (math.exp(fmean(years[i][key] for i in ids))
                - math.exp(fmean(years[i]["B"] for i in ids)))

    rng = random.Random(405)
    draws = []
    for _ in range(10000):
        starts = [rng.randrange(n) for _ in range(n//3)]
        draws.append(delta([(s+j) % n for s in starts for j in range(3)]))
    draws.sort()
    windows = [rows[i:i+60] for i in range(len(rows)-59)]
    wins = sum(math.prod(1+r[key] for r in w) > math.prod(1+r["B"] for r in w)+1e-12
               for w in windows)
    return dict(short_years=[YEARS[i] for i in short],
                short_wins=sum(years[i][key] > years[i]["B"] for i in short),
                best_year=YEARS[best], ex_best_delta=delta([i for i in range(n) if i != best]),
                interval=[draws[249], draws[9749]], rolling60_wins=wins, rolling60_n=len(windows))


def study():
    rates, returns = inputs()
    rows, signals = simulate(rates, returns)
    stress, _ = simulate(rates, returns, multiplier=3)
    report = dict(sha256=HASH, main=summary(rows), stress=summary(stress),
                  disagree=[d["year"] for d in signals if d["E1"] != d["E2"]],
                  diagnostics={k: diagnostics(rows, signals, k) for k in ("E1", "E2")})
    return report, signals


if __name__ == "__main__":
    result, signals = study()
    (HERE / "summary.json").write_text(json.dumps(result, indent=2)+"\n")
    with (HERE / "signals.csv").open("w", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=list(signals[0]), lineterminator="\n")
        writer.writeheader()
        writer.writerows(signals)
