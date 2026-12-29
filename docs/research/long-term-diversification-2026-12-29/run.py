"""L-409: annual equal-weight sector baskets. Offline and standard library only."""
import csv
import json
import math
import random
from collections import Counter
from hashlib import sha256
from itertools import combinations
from pathlib import Path
from statistics import correlation, fmean, stdev

HERE = Path(__file__).resolve().parent
SOURCE = HERE.parent / "sector-rotation-2026-11-26/inputs/processed"
KF = SOURCE / "kf12_vw.csv"
ETF = SOURCE / "etf_month_end_adjclose.csv"
MARKET = HERE.parent / "trend-1871-2026-11-26/inputs/ff-factors.json"
HASH = {KF.name: "4f27d815bb156593389e18ac8e18fb8eee964fa9a59d7ff4c2cbd71eb2231e46",
        ETF.name: "5dd292cad9a6273998a8fdfa5a11e55d3ac5f147ee3cde4a9a2379538c498cfb",
        MARKET.name: "018909a848fe11e6439f7799e2b4d989783f92b763de06d8191be288a2a629e8"}
PERIODS = {"kf": [(1932, 2025), (1932, 1978), (1979, 2025), (2005, 2025)],
           "etf": [(2005, 2025), (2005, 2014), (2015, 2025)]}
KEYS = ("B", "E1", "E2", "M")


def inputs(source):
    path = ETF if source == "etf" else KF
    for p in (path, MARKET):
        if sha256(p.read_bytes()).hexdigest() != HASH[p.name]:
            raise ValueError(f"Changed input {p.name}")
    start = "1998-12" if source == "etf" else "1926-12"
    with path.open() as f:
        records = [r for r in csv.DictReader(f) if start <= r["month"] <= "2025-12"]
    names = sorted(set(records[0]) - {"month", "Other", "SPY"})
    if len(names) != (9 if source == "etf" else 11):
        raise ValueError("Unexpected sector pool")
    market = {m: ((x+r)/100, r/100) for m, x, r in json.loads(MARKET.read_text())["rows"]}
    expected = [f"{y}-{m:02d}" for y in range(int(start[:4]), 2026) for m in range(1, 13)
                if f"{y}-{m:02d}" >= start]
    if [r["month"] for r in records] != expected:
        raise ValueError("Missing sector observations")
    months, panel, large, rf = [], [], [], []
    for i, r in enumerate(records):
        if source == "etf" and i == 0:
            continue
        month = r["month"]
        mkt, rate = market[month]
        if source == "etf":
            row = tuple(float(r[k])/float(records[i-1][k])-1 for k in names)
            mkt = float(r["SPY"])/float(records[i-1]["SPY"])-1
        else:
            row = tuple(float(r[k])/100 for k in names)
        if any(not math.isfinite(x) or x <= -0.9999 for x in (*row, mkt, rate)):
            raise ValueError(f"Missing return {month}")
        months.append(month)
        panel.append(row)
        large.append(mkt)
        rf.append(rate)
    return names, months, panel, large, rf


def pair_scores(sample, n_tail):
    columns = list(zip(*sample))
    tail = [set(sorted(range(len(col)), key=lambda i: (col[i], i))[:n_tail]) for col in columns]
    return {(i, j): (correlation(columns[i], columns[j]), len(tail[i] & tail[j]))
            for i, j in combinations(range(len(columns)), 2)}


def scores(indices, pairs):
    values = [pairs[p] for p in combinations(indices, 2)]
    return fmean(c for c, _ in values), sum(n for _, n in values)


def select(panel, january):
    # December is the execution month. Only returns through November enter the signal.
    if january < 61:
        raise ValueError("Need 60 months plus an execution month")
    pairs = pair_scores(panel[january-61:january-1], 12)
    pool = tuple(range(len(panel[0])))
    ranks = []
    for group in combinations(pool, 5):
        corr, overlap = scores(group, pairs)
        ranks.append((overlap, round(corr, 12), group))
    return {"B": pool, "E1": min(ranks, key=lambda t: t[1:])[2], "E2": min(ranks)[2]}


def simulate(inputs_, allocation, source, multiplier=1):
    names, months, panel, market, rf = inputs_
    prior = {k: (0.0,) * (1 if k == "M" else len(names)) for k in KEYS}
    cost = multiplier * (0.0005 if source == "etf" else 0.001)
    rows = []
    for year, selected in allocation.items():
        start = months.index(f"{year}-01")
        for i in range(start, start+12):
            row = dict(month=months[i], rf=rf[i])
            for k in KEYS:
                weights = prior[k]
                traded = 0.0
                if i == start:
                    if k == "M":
                        weights = (1.0,)
                    else:
                        picks = selected[k]
                        weights = tuple(1/len(picks) if j in picks else 0 for j in range(len(names)))
                    traded = sum(abs(a-b) for a, b in zip(weights, prior[k]))
                returns = (market[i],) if k == "M" else panel[i]
                values = [w*(1+x) for w, x in zip(weights, returns)]
                gross = sum(values)
                prior[k] = tuple(x/gross for x in values)
                annual_fee = (0.0003 if k == "M" else 0.001) if source == "kf" else 0.0
                row[k] = gross*(1-cost*traded)*(1-annual_fee/12)-1
                row[k+"_traded"] = traded
            rows.append(row)
    return rows


def metrics(rows, key):
    xs = [r[key] for r in rows]
    excess = [r[key]-r["rf"] for r in rows]
    nav = peak = 1
    worst = 0
    for x in xs:
        nav *= 1+x
        peak = max(nav, peak)
        worst = max(worst, 1-nav/peak)
    return dict(cagr=nav**(12/len(xs))-1, mdd=worst, vol=stdev(xs)*math.sqrt(12),
                sharpe=fmean(excess)/stdev(excess)*math.sqrt(12),
                traded=12*fmean(r[key+"_traded"] for r in rows))


def summary(rows, source):
    report = {}
    for start, end in PERIODS[source]:
        sample = [r for r in rows if start <= int(r["month"][:4]) <= end]
        stats = {k: metrics(sample, k) for k in KEYS}
        for v in stats.values():
            v["delta"] = v["cagr"] - stats["B"]["cagr"]
            v["mdd_change"] = v["mdd"] - stats["B"]["mdd"]
        report[f"{start}-01:{end}-12"] = stats
    return report


def diagnostics(rows, key):
    annual = [{k: sum(math.log1p(r[k]) for r in rows[i:i+12]) for k in ("B", key)}
              for i in range(0, len(rows), 12)]
    n = len(annual)
    best = max(range(n), key=lambda i: annual[i][key]-annual[i]["B"])

    def delta(ids):
        return (math.exp(fmean(annual[i][key] for i in ids))
                - math.exp(fmean(annual[i]["B"] for i in ids)))

    rng = random.Random(409)
    draws = []
    for _ in range(10000):
        starts = [rng.randrange(n) for _ in range(math.ceil(n/3))]
        draws.append(delta([(s+j) % n for s in starts for j in range(3)][:n]))
    draws.sort()
    windows = [rows[i:i+60] for i in range(len(rows)-59)]
    wins = sum(math.prod(1+r[key] for r in w) > math.prod(1+r["B"] for r in w) for w in windows)
    return dict(interval=[draws[249], draws[9749]], best_year=int(rows[12*best]["month"][:4]),
                ex_best_delta=delta([i for i in range(n) if i != best]),
                rolling60_wins=wins, rolling60_n=len(windows))


def evaluate(inputs_, allocation):
    # Assess only after allocations are fixed. These data cannot enter sector selection.
    names, months, panel, _, _ = inputs_
    realized = {k: [] for k in ("B", "E1", "E2")}
    for year, selected in allocation.items():
        i = months.index(f"{year}-01")
        pairs = pair_scores(panel[i:i+12], 3)
        for k, group in selected.items():
            corr, shared = scores(group, pairs)
            realized[k].append((corr, shared/(3*math.comb(len(group), 2))))
    out = {"identical_years": sum(a["E1"] == a["E2"] for a in allocation.values())}
    for k, years in realized.items():
        out[k] = dict(corr=fmean(v[0] for v in years), co_tail=fmean(v[1] for v in years),
                      counts=Counter(names[j] for a in allocation.values() for j in a[k]))
    return out


def study(source):
    data = inputs(source)
    names, months, panel, _, _ = data
    start, end = PERIODS[source][0]
    allocation = {year: select(panel, months.index(f"{year}-01")) for year in range(start, end+1)}
    rows = simulate(data, allocation, source)
    report = dict(main=summary(rows, source),
                  stress=summary(simulate(data, allocation, source, 3), source),
                  mechanism=evaluate(data, allocation),
                  diagnostics={k: diagnostics(rows, k) for k in ("E1", "E2")})
    decisions = [dict(sample=source, year=y, signal=f"{y-1}-11", trade=f"{y-1}-12",
                      **{k: " ".join(names[j] for j in a[k]) for k in ("E1", "E2")})
                 for y, a in allocation.items()]
    return report, decisions


if __name__ == "__main__":
    result, picks = study("kf")
    result["etf"], extra = study("etf")
    result["sha256"] = HASH
    (HERE / "summary.json").write_text(json.dumps(result, indent=2)+"\n")
    with (HERE / "selections.csv").open("w", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=list(picks[0]), lineterminator="\n")
        writer.writeheader()
        writer.writerows(picks+extra)
