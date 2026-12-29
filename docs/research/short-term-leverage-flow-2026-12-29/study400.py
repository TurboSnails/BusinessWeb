"""L-400. Long-only ETF day trades after high estimated leverage demand."""
import gzip
import json
from collections import defaultdict
from datetime import date
from hashlib import sha256
from math import sqrt
from statistics import mean

import numpy as np
from numpy.lib.stride_tricks import sliding_window_view
from scipy.stats import t

from capture400 import AUM, CAL, HERE, PAIRS, PRICES, read

FEE = .0005


def prior(values, n, fn=np.median):
    """Result[i] uses only [i-n, i)."""
    out = np.full(len(values), np.nan)
    out[n:] = fn(sliding_window_view(values[:-1], n), axis=1)
    return out


def signals(prices, div, plus, minus):
    close = prices[:, 1]
    returns = (close + div)/np.roll(close, 1)-1
    returns[0] = np.nan
    volatility = prior(returns, 20, lambda data, axis: np.std(data, axis=axis, ddof=1))
    # No current NAV or shares. Product coefficients are L*(L-1).
    elasticity = np.roll(6*plus + 12*minus, 1)/prior(close*prices[:, 4], 20)
    baseline = prior(elasticity, 252)
    return -returns, volatility, elasticity, baseline


def candidates(symbol, source, calendar, snapshot):
    days = snapshot["days"]
    first = calendar.index(days[0])
    assert days == calendar[first:first+len(days)]
    assert days[0] == "2010-03-01" and days[-1] == "2026-10-30"
    assert not source["splits"] and len(source["rows"]) == len(calendar)
    px = np.array(source["rows"][first:first+len(days)+1], dtype=float)
    op, cl, hi, lo, vol, _ = px.T
    good = (vol > 0) & (lo > 0) & (lo <= op) & (op <= hi) & (lo <= cl) & (cl <= hi)
    assert len(px) == len(days)+1 and good.all()
    div = np.array([source["div"].get(d, 0.) for d in calendar[first:first+len(px)]])
    assets = [np.array(snapshot["funds"][s]["usd"], dtype=float) for s in PAIRS[symbol]]
    assert all(len(v) == len(days) and np.all(v > 0) for v in assets)
    loss, sigma, coeff, base = signals(px[:-1], div[:-1], *assets)
    start = next(i for i, d in enumerate(days) if d >= "2011-05")
    assert np.isfinite(base[start:]).all() and np.all(sigma[start:] > 0)
    rows = []
    for i in range(start, len(days)):
        if loss[i] < sigma[i]:
            continue
        j = i+1
        ratio = cl[j]/op[j]
        rows.append(dict(signal=days[i], entry=calendar[first+j], high=bool(coeff[i] > base[i]),
                         coeff=coeff[i], median252=base[i], loss=loss[i]*10000,
                         sigma=sigma[i]*10000, z=loss[i]/sigma[i],
                         pressurePct=coeff[i]*loss[i]*100, buy=op[j], sell=cl[j],
                         overnight=10000*((op[j]+div[j])/cl[i]-1),
                         gross=10000*(ratio-1), net=10000*(ratio*(1-FEE)/(1+FEE)-1),
                         double=10000*(ratio*(1-2*FEE)/(1+2*FEE)-1)))
    return rows, days[start+1], calendar[first+len(days)]


def match(rows):
    peers = defaultdict(list)
    for r in rows:
        if not r["high"]:
            peers[r["signal"][:4]].append(r)
    for r in rows:
        if not r["high"]:
            continue
        def rank(p):
            return abs(p["loss"]-r["loss"]), abs(p["z"]-r["z"]), p["signal"]
        pool = [p for p in peers[r["signal"][:4]]
                if abs(p["loss"]-r["loss"]) <= 50 and abs(p["z"]-r["z"]) <= .5]
        group = sorted(pool, key=rank)[:3]
        r["controls"] = [p["signal"] for p in group]
        if group:
            ref = {k: mean(p[k] for p in group)
                   for k in ("loss", "z", "gross", "net", "pressurePct", "overnight")}
            r.update(ref=ref, diff=r["net"]-ref["gross"], same=r["net"]-ref["net"],
                     doubleDiff=r["double"]-ref["gross"])


def account(rows, start, end):
    wealth = peak = 100000.
    dd = 0.
    for r in rows:
        dd = max(dd, 1-wealth/((1+FEE)*peak))
        wealth *= 1+r["net"]/10000
        r["balanceUSD"] = wealth
        peak = max(wealth, peak)
        dd = max(dd, 1-wealth/peak)
    years = (date.fromisoformat(end)-date.fromisoformat(start)).days/365.2425
    return dict(start=start, end=end, endUSD=wealth, cagrPct=100*((wealth/100000)**(1/years)-1),
                maxDrawdownPct=100*dd)


def inference(paired):
    avg = mean(r["diff"] for r in paired)
    sums = defaultdict(float)
    for r in paired:
        sums[r["signal"][:4]] += r["diff"]-avg
    g = len(sums)
    se = sqrt(sum(v*v for v in sums.values())*g/(g-1))/len(paired)
    width = float(t.ppf(.975, g-1))*se
    return dict(years=g, t=avg/se, p=float(t.sf(avg/se, g-1)), ci95=[avg-width, avg+width])


def summary(rows):
    paired = [r for r in rows if r["controls"]]
    return dict(n=len(rows), net=mean(r["net"] for r in rows), matched=len(paired),
                pairedNet=mean(r["net"] for r in paired), diff=mean(r["diff"] for r in paired))


def analyze(rows, start, end):
    match(rows)
    selected = [r for r in rows if r["high"]]
    pairs = [r for r in selected if r["controls"]]
    trim = sorted(pairs, key=lambda r: r["diff"])[:-10]
    diag = {k: dict(target=mean(r[k] for r in pairs), control=mean(r["ref"][k] for r in pairs))
            for k in ("pressurePct", "loss", "z", "overnight", "gross", "net")}
    return dict(**summary(selected), **inference(pairs), account=account(selected, start, end),
                candidates=len(rows), controlsUsed=len({d for r in pairs for d in r["controls"]}),
                coveragePct=100*len(pairs)/len(selected), diagnostics=diag,
                winPct=100*mean(bool(r["net"] > 0) for r in selected),
                gross=mean(r["gross"] for r in selected), worst=min(r["net"] for r in selected),
                early=summary([r for r in selected if r["signal"] < "2019"]),
                late=summary([r for r in selected if r["signal"] >= "2019"]),
                recent=summary([r for r in selected if r["signal"] >= "2022"]),
                same=mean(r["same"] for r in pairs), doubleDiff=mean(r["doubleDiff"] for r in pairs),
                noTop10=mean(r["diff"] for r in trim))


def passes(s):
    pressure = s["diagnostics"]["pressurePct"]
    return (s["matched"] >= 100 and s["coveragePct"] >= 75 and pressure["target"] > pressure["control"]
            and min(s["net"], s["diff"]) >= 5 and s["t"] >= 3 and s["holm"] <= .05
            and min(s["early"]["matched"], s["late"]["matched"]) >= 30
            and all(min(s[k]["net"], s[k]["diff"]) > 0 for k in ("early", "late", "recent"))
            and min(s["doubleDiff"], s["noTop10"]) > 0 and s["account"]["endUSD"] > 100000)


def run():
    prices, days, assets = read(PRICES), read(CAL)["days"]["XNYS"], read(AUM)
    stats, trades = {}, {}
    for sym in PAIRS:
        rows, start, end = candidates(sym, prices[sym], days, assets)
        stats[sym] = analyze(rows, start, end)
        trades[sym] = rows
    prev = 0
    for i, s in enumerate(sorted(stats.values(), key=lambda r: r["p"])):
        s["holm"] = prev = min(1, max(prev, (len(stats)-i)*s["p"]))
        s["observe"] = bool(passes(s))
    return dict(stats=stats, inputs={p.name: sha256(p.read_bytes()).hexdigest()
                                    for p in [AUM, CAL, PRICES]},
                units="Returns, loss and sigma in bp. Pct denotes percent. Prices in USD."), trades


if __name__ == "__main__":
    result, details = run()
    (HERE/"results.json").write_text(json.dumps(result, indent=2, allow_nan=False)+"\n")
    raw = json.dumps(details, separators=(",", ":"), allow_nan=False).encode()
    (HERE/"trades.json.gz").write_bytes(gzip.compress(raw, mtime=0))
