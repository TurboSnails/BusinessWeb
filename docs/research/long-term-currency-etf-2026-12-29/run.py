"""L-399: actual USD ETF share prices. No raw fund prices stored in the outputs."""
import argparse
import csv
import io
import json
import math
import random
import subprocess
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from pathlib import Path
from statistics import fmean, stdev

HERE = Path(__file__).resolve().parent
HASH = json.loads((HERE / "hashes.json").read_text())
URL = ("https://www.kaggle.com/api/v1/datasets/download/jacksoncrow/stock-market-dataset/"
       "etfs%2F{}.csv?datasetVersionNumber=2")
FUNDS = dict(AU="EWA", BE="EWK", CA="EWC", FR="EWQ", DE="EWG", IT="EWI", JP="EWJ",
             NL="EWN", NO="ENOR", ES="EWP", SE="EWD", CH="EWL", GB="EWU", US="SPY")
# Dict order here follows L-392's English country names, including UK then US.
SYMBOLS = tuple(FUNDS.values())
KEYS = ("B", "E1", "B2", "E2")
PERIODS = [("1996-07", "2019-12"), ("1996-07", "2012-06"), ("2012-07", "2019-12")]
ZERO = (0.0,) * len(SYMBOLS)


def load_data(directory=None):
    def load(ticker):
        raw = ((directory / (ticker+".csv")).read_bytes() if directory else
               subprocess.check_output(["curl", "-fsSL", "--max-time", "40", "--retry", "2",
                                        URL.format(ticker)]))
        if sha256(raw).hexdigest() != HASH[ticker]:
            raise ValueError(f"Unexpected archive hash for {ticker}")
        rows = {}
        for r in csv.DictReader(io.StringIO(raw.decode())):
            d = r["Date"]
            quote = float(r["Adj Close"]), float(r["Close"]), int(r["Volume"])
            if d in rows or not all(math.isfinite(x) and x > 0 for x in quote[:2]):
                raise ValueError((ticker, d))
            rows[d] = quote
        return rows

    with ThreadPoolExecutor(max_workers=4) as pool:
        funds = dict(zip(SYMBOLS, pool.map(load, SYMBOLS)))
    bis = (HERE.parent / "long-term-currency-2026-12-29/bis-reer.csv").read_bytes()
    if sha256(bis).hexdigest() != HASH["bis-reer"]:
        raise ValueError("BIS vintage changed")
    index = {r["month"]: tuple(float(r[c]) for c in FUNDS)
             for r in csv.DictReader(io.StringIO(bis.decode()))}
    days = sorted(d for d in funds["SPY"] if "1996-06-28" <= d <= "2019-12-31")
    first = {t: min(rows) for t, rows in funds.items()}
    for t, quotes in funds.items():
        if any(d not in quotes for d in days if d >= first[t]):
            raise ValueError(f"Missing observations in {t}")
    return funds, index, days, first


def targets(month, first, index):
    end = month[:5] + ("04" if month.endswith("06") else "10")
    old = str(int(end[:4])-1) + end[4:]
    changes = [b/a - 1 for a, b in zip(index[old], index[end])]
    eligible = [j for j, t in enumerate(SYMBOLS) if first[t][:7] <= end]
    weak = sorted(eligible, key=lambda j: (changes[j], j))[:5]
    return (end, tuple(1/len(eligible) if j in eligible else 0 for j in range(14)),
            tuple(0.2 if j in weak else 0 for j in range(14)))


def drift(previous, ratios):
    if not any(previous):
        return 1.0, previous
    values = [w*g for w, g in zip(previous, ratios)]
    total = sum(values)
    return total, tuple(x/total for x in values)


def execute(previous, goal, volumes, age):
    traded = [abs(a-b) for a, b in zip(previous, goal)]
    if any(v <= 0 and x > 1e-12 for x, v in zip(traded, volumes)):
        return previous, 0, ("expired" if age == 10 else "waiting")
    return goal, sum(traded), "filled"


def simulate(data, fee=0.001, price=0):
    funds, index, days, first = data
    eom = {d[:7]: d for d in days}
    nav = dict.fromkeys(KEYS, 1.0)
    positions = dict.fromkeys(KEYS, ZERO)
    pending, trades, daily = {}, [], []
    for n, d in enumerate(days):
        prices = [funds[t].get(d, (1, 1, 0)) for t in SYMBOLS]
        ratios = [q[price] / funds[t].get(days[n-1], (1, 1, 0))[price] if n else 1
                  for t, q in zip(SYMBOLS, prices)]
        month = d[:7]
        if eom[month] == d and month.endswith(("06", "12")) and d != days[-1]:
            signal, base, weak = targets(month, first, index)
            for k in KEYS:
                target = base if k.startswith("B") else weak
                lag = int(k in ("B2", "E2"))
                pending[k] = (n+lag, target, dict(key=k, signal=signal, scheduled=d,
                              first_attempt=days[n+lag], pool=sum(x > 0 for x in base),
                              tickers=" ".join(t for t, w in zip(SYMBOLS, target) if w)))
        row = {"day": d}
        for k in KEYS:
            gross, positions[k] = drift(positions[k], ratios)
            nav[k] *= gross
            traded = 0
            if k in pending and n >= pending[k][0]:
                start, target, log = pending[k]
                positions[k], traded, state = execute(positions[k], target,
                                                      [q[2] for q in prices], n-start)
                if state != "waiting":
                    trades.append(dict(**log, status=state, last_attempt=d, extra_days=n-start,
                                       turnover=round(traded, 10)))
                    del pending[k]
                    nav[k] *= 1 - traded*fee
            row[k] = nav[k]
            row[k+"_traded"] = traded
        daily.append(row)
    if pending:
        raise ValueError("Unresolved orders")
    monthly = [row for row in daily if row["day"] == eom[row["day"][:7]]][1:]
    return daily, monthly, trades


def drawdown(levels, initial):
    peak = initial
    worst = 0
    for nav in levels:
        peak = max(peak, nav)
        worst = max(worst, 1 - nav/peak)
    return worst


def summary(daily, monthly):
    out = {}
    for start, end in PERIODS:
        i = next(j for j, r in enumerate(monthly) if r["day"][:7] == start)
        months = [r for r in monthly if start <= r["day"][:7] <= end]
        days = [r for r in daily if start <= r["day"][:7] <= end or (i == 0 and r is daily[0])]
        stats = {}
        for k in KEYS:
            initial = monthly[i-1][k] if i else 1
            levels = [r[k] for r in months]
            returns = [b/a - 1 for a, b in zip([initial] + levels, levels)]
            stats[k] = dict(cagr=(levels[-1]/initial)**(12/len(levels))-1,
                            mdd=drawdown(levels, initial),
                            daily_mdd=drawdown([r[k] for r in days], initial),
                            vol=stdev(returns)*math.sqrt(12),
                            traded=sum(r[k+"_traded"] for r in days)*12/len(months))
        for k, s in stats.items():
            pair = "B2" if k in ("E2", "B2") else "B"
            s["delta"] = s["cagr"] - stats["B"]["cagr"]
            s["mdd_change"] = s["mdd"] - stats["B"]["mdd"]
            s["matched_base"] = pair
            s["matched_delta"] = s["cagr"] - stats[pair]["cagr"]
            s["matched_mdd_change"] = s["mdd"] - stats[pair]["mdd"]
        out[start+":"+end] = stats
    return out


def diagnostics(monthly, key, base):
    levels = [{key: 1.0, base: 1.0}] + monthly
    blocks = [{k: math.log(levels[i+6][k] / levels[i][k]) for k in (key, base)}
              for i in range(0, len(monthly), 6)]
    n = len(blocks)
    best = max(range(n), key=lambda i: blocks[i][key]-blocks[i][base])

    def delta(ids):
        return (math.exp(2*fmean(blocks[i][key] for i in ids)) -
                math.exp(2*fmean(blocks[i][base] for i in ids)))

    rng = random.Random(399)
    samples = []
    for _ in range(10000):
        starts = [rng.randrange(n) for _ in range(math.ceil(n/6))]
        samples.append(delta([(s+j) % n for s in starts for j in range(6)][:n]))
    samples.sort()
    wins = sum(levels[i+60][key]/levels[i][key] > levels[i+60][base]/levels[i][base]
               for i in range(len(levels)-60))
    return dict(base=base, best_half_start=monthly[best*6]["day"][:7],
                ex_best_delta=delta([i for i in range(n) if i != best]),
                interval=[samples[249], samples[9749]], rolling60_wins=wins,
                rolling60_n=len(levels)-60,
                ex_launch_delta=delta(list(range(1, n))))


def study(data):
    daily, monthly, trades = simulate(data)
    report = dict(main=summary(daily, monthly), stress=summary(*simulate(data, 0.003)[:2]),
                  price_only=summary(*simulate(data, price=1)[:2]),
                  diagnostics={k: diagnostics(monthly, k, b) for k, b in (("E1", "B"), ("E2", "B2"))})
    return report, trades


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--dir", type=Path, help="Private directory of frozen ETF CSVs")
    options = parser.parse_args()
    report, trades = study(load_data(options.dir))
    (HERE / "summary.json").write_text(json.dumps(report, indent=2)+"\n")
    with (HERE / "orders.csv").open("w", newline="") as f:
        writer = csv.DictWriter(f, list(trades[0]), lineterminator="\n")
        writer.writeheader()
        writer.writerows(trades)


if __name__ == "__main__":
    main()
