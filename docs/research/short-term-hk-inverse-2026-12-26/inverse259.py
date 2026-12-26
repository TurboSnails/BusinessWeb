"""Long positions in listed inverse products on previously frozen reopening days."""

import csv
import gzip
import json
import math
import sys
from datetime import date
from statistics import mean, median

from fetch259 import END, HERE, OLD, START, write

sys.path.insert(0, str(OLD))
from study257 import CUT, holm, inference

CAPITAL = 100000.0
MULT = {"7300": 1, "7500": 2}


def rows(path):
    with path.open() as f:
        return list(csv.DictReader(f))


def valid(x):
    return bool(
        x
        and all(t is not None and math.isfinite(t) and t > 0 for t in x)
        and x[3] <= min(x[:2]) <= max(x[:2]) <= x[2]
    )


def rate(o, c, fee=0.001, slip=0.0):
    return (c - slip) * (1 - fee) / ((o + slip) * (1 + fee)) - 1


def fee_paid(n, price, fee=0.001):
    return max(10.0, n * price * fee) if n else 0.0


def pnl(n, o, c, fee=0.001, slip=0.0):
    return (
        n * (c - o - 2 * slip) - fee_paid(n, o + slip, fee) - fee_paid(n, c - slip, fee)
    )


def size(cash, multiple, history):
    vol = median(x[4] if valid(x) else 0.0 for x in history)
    if not valid(history[-1]) or sum(map(valid, history)) < 10:
        return 0, 0.0, vol
    limit = round(history[-1][1] * 1.1, 8)
    budget = cash / multiple
    n = int(min(vol * 0.001, budget / limit) // 100) * 100
    while n and n * limit + fee_paid(n, limit) > budget + 1e-9:
        n -= 100
    return n, limit, vol


def event_row(q, k, day, pool, underlying):
    o, c, h, l, v = q[k]["tx"][day]
    vals = [x[1] / x[0] - 1 for x in pool]
    base = mean(vals)
    hsi = q["HSI"]["tx"][day]
    assert valid(hsi)
    inv = MULT[k] * (1 - hsi[1] / hsi[0])
    proxy = -MULT[k] * float(underlying)
    net = rate(o, c)
    row = {
        "code": k,
        "buy": day,
        "open": o,
        "close": c,
        "high": h,
        "low": l,
        "volume": v,
        "gross": c / o - 1,
        "net": net,
        "control": base,
        "controls": len(vals),
        "diff": net - base,
        "double": rate(o, c, 0.002),
        "extra": rate(o, c, slip=0.01),
        "index_inverse": inv,
        "tracker_inverse": proxy,
        "tracking": c / o - 1 - inv,
    }
    for source in ["sina", "yh"]:
        x = q[k][source].get(day)
        row[source + "_open"] = x[0] if x else None
        row[source + "_close"] = x[1] if x else None
        row[source + "_net"] = rate(*x[:2]) if valid(x) else None
    return row


def run(k, q, daily, es):
    tx = q[k]["tx"]
    mult = MULT[k]
    ds = [x["day"] for x in daily]
    free = [
        x
        for x in daily
        if x["day"] >= START[k] and x["blocked"] == "False" and valid(tx.get(x["day"]))
    ]
    trades = []
    missing = []
    cash = peak = CAPITAL
    dd = low_dd = 0.0
    for e in es:
        d = e["R"]
        if d < START[k]:
            continue
        if not valid(tx.get(d)):
            missing.append(d)
            continue
        j = ds.index(d)
        pool = [
            tx[a["day"]]
            for a in free
            if a["day"][:4] == d[:4] and a["weekday"] == daily[j]["weekday"]
        ]
        x = event_row(q, k, d, pool, e["intraday"])
        o = x["open"]
        c = x["close"]
        requested, limit, med = size(cash, mult, [tx.get(t) for t in ds[j - 20 : j]])
        n = requested if o <= limit else 0
        low = cash + pnl(n, o, x["low"])
        gain = pnl(n, o, c)
        x.update(
            prior=cash,
            limit=limit,
            median_volume=med,
            requested=requested,
            qty=n,
            participation=n / x["volume"],
            notional=n * o,
            weight=n * o / cash,
            profit=gain,
            double_profit=pnl(n, o, c, 0.002),
            extra_profit=pnl(n, o, c, slip=0.01),
            low_value=low,
        )
        cash += gain
        peak = max(peak, cash)
        dd = min(dd, cash / peak - 1)
        x.update(nav=cash, drawdown=cash / peak - 1)
        trades.append(x)
    peak = CAPITAL
    for r in trades:
        low_dd = min(low_dd, r["low_value"] / peak - 1)
        peak = max(peak, r["nav"])
    years = (date.fromisoformat(END) - date.fromisoformat(START[k])).days / 365.25
    acct = {
        "final": cash,
        "profit": cash - CAPITAL,
        "cagr": (cash / CAPITAL) ** (1 / years) - 1,
        "mdd": dd,
        "low_dd": low_dd,
        "filled": sum(x["qty"] > 0 for x in trades),
        "double_profit": sum(x["double_profit"] for x in trades),
        "extra_profit": sum(x["extra_profit"] for x in trades),
        "drop3": sum(sorted(r["profit"] for r in trades)[:-3]),
        "max_part": max(x["participation"] for x in trades),
        "median_weight": median(x["weight"] for x in trades),
        "mean_weight": mean(x["weight"] for x in trades),
    }
    s = {
        key: mean(x[key] for x in trades)
        for key in [
            "gross",
            "net",
            "control",
            "diff",
            "double",
            "extra",
            "index_inverse",
            "tracker_inverse",
            "tracking",
        ]
    }
    common = [
        x for x in trades if x["sina_net"] is not None and x["yh_net"] is not None
    ]
    s.update(
        n=len(trades),
        missing=missing,
        wins=sum(x["net"] > 0 for x in trades),
        common_sources=len(common),
        mean_sources={
            z: mean(x[z] for x in common) for z in ["net", "sina_net", "yh_net"]
        },
        min_controls=min(x["controls"] for x in trades),
        tracking_mae=mean(abs(x["tracking"]) for x in trades),
        early=mean(x["diff"] for x in trades if x["buy"] < CUT),
        late=mean(x["diff"] for x in trades if x["buy"] >= CUT),
        drop3=mean(sorted(x["diff"] for x in trades)[:-3]),
        diff_double=s["double"] - s["control"],
        diff_extra=s["extra"] - s["control"],
        account=acct,
        **inference(trades),
    )
    return trades, s


def passed(s):
    return (
        s["n"] >= 30
        and not s["missing"]
        and s["t"] >= 3
        and s["holm"] <= 0.05
        and s["account"]["profit"] > 0
        and all(
            s[x] > 0
            for x in [
                "net",
                "diff",
                "early",
                "late",
                "drop3",
                "diff_double",
                "diff_extra",
            ]
        )
    )


def main():
    q = json.loads(gzip.decompress((HERE / "quotes.json.gz").read_bytes()))
    daily = rows(OLD / "daily.csv")
    es = rows(OLD / "episodes.csv")
    assert len(es) == 46 and daily[-1]["day"] == END
    stats = {}
    book = {}
    annual = []
    for k in MULT:
        a, s = run(k, q, daily, es)
        book[k] = {x["buy"]: x for x in a}
        stats[k] = s
        for y in s["annual_sum"]:
            g = [x for x in a if x["buy"][:4] == y]
            annual.append(
                {
                    "code": k,
                    "year": y,
                    "n": len(g),
                    "net": mean(x["net"] for x in g),
                    "diff": mean(x["diff"] for x in g),
                    "profit": sum(x["profit"] for x in g),
                }
            )
    holm(stats)
    for k, s in stats.items():
        s["watch"] = passed(s)
        print(k, s)
    shared = sorted(set.intersection(*(set(b) for b in book.values())))
    common = {k: mean(b[d]["net"] / MULT[k] for d in shared) for k, b in book.items()}
    print("paired", len(shared), common)
    write("orders.csv", [x for b in book.values() for x in b.values()])
    write("annual.csv", annual)
    (HERE / "results.json").write_text(
        json.dumps(
            {"stats": stats, "common_n": len(shared), "common": common},
            indent=2,
            allow_nan=False,
        )
        + "\n"
    )


if __name__ == "__main__":
    main()
