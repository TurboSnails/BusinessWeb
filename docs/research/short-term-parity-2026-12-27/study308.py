"""Direction chosen on yesterday's close. Values and prices in cents and hundredths of a point."""

from collections import Counter
from datetime import date
from statistics import mean

import numpy as np

from source308 import contracts, read, save

# isort: split
from run285 import test

RULES = [k + w + m for k in ("IO", "HO", "MO") for w in "WZ" for m in "AB"]


def px(x):
    return round(x * 100)


def divide(x, d):
    return (2 * x + d) // (2 * d)


def bp(price, m, rate):
    return divide(price * m * rate, 10000)


def gap(p, k):
    return p[0] - k - p[1] + p[2]


def ticket(quote, prev, side, limit, multiple=1, strict=False):
    ceiling = prev + side * 40
    if quote <= 0 or (
        limit and (side * (quote - ceiling) > 0 or (strict and quote == ceiling))
    ):
        return None
    order = quote + 40 * side * multiple
    if limit:
        order = side * min(side * order, side * ceiling)
    return order if order >= 20 else None


def prepare(key, ym, days, ids, books):
    strike = int(ids[1].split("-")[-1]) * 100
    m = 200 if key.startswith("MO") else 300
    units = m // 100
    signal, entry, expiry = days[0], days[1], days[-1]
    prev = [books[signal][k] for k in ids]
    prices = [px(z[6]) for z in prev]
    yesterday = gap(prices, strike)
    sign = (yesterday > 0) - (yesterday < 0)
    eligible = all(
        p > 0 and z[3] >= n and z[5] > 0
        for p, z, n in zip(prices, prev, [1, units, units], strict=True)
    )
    current = [books[entry][k] for k in ids]
    opening = []
    vwap = []
    for z, n, factor, side in zip(
        current, [1, units, units], [m, 100, 100], [-sign, sign, -sign], strict=True
    ):
        if z[3] < n or not z[0]:
            opening.append(0)
            vwap.append(0)
            continue
        opening.append(px(z[0]))
        assert z[2] <= z[0] <= z[1] and opening[-1] % 20 == 0
        # CSV turnover in ten thousand yuan. Round buyer up and seller down.
        cash = round(z[4] * 1e6)
        denom = round(z[3]) * factor
        assert z[2] - 0.01 <= cash / denom / 100 <= z[1] + 0.01
        vwap.append(
            ((cash + denom * 20 - 1 if side > 0 else cash) // (denom * 20)) * 20
        )
    marks = {s: [px(books[s][k][7]) for k in ids] for s in days[1:]}
    final = marks[expiry]
    assert final[1:] == [max(final[0] - strike, 0), max(strike - final[0], 0)]
    span = (date.fromisoformat(expiry) - date.fromisoformat(entry)).days + 1
    reserve = strike * m
    carry = divide(reserve * 2 * span, 36500)
    gate = 120 * m + bp(prices[0], m, 3) + 6400 * units + carry
    return {
        "key": key,
        "ym": ym,
        "ids": ids,
        "signal": signal,
        "entry": entry,
        "expiry": expiry,
        "strike": strike,
        "m": m,
        "units": units,
        "prev": prices,
        "opening": opening,
        "vwap": vwap,
        "marks": marks,
        "sign": sign,
        "eligible": eligible,
        "reserve": reserve,
        "carry": carry,
        "gate": gate,
        "spread": yesterday,
        "openGap": gap(opening, strike) if min(opening) > 0 else None,
    }


def simulate(
    r, limit=False, scale=1, strict=False, average=False, omit=-1, direction=None
):
    h = r["sign"] if direction is None else direction
    m = r["m"]
    q = r["units"]
    sides = [-h, h, -h]
    send = r["eligible"] and h != 0 and (not limit or abs(r["spread"]) * m > r["gate"])
    fills = [
        ticket(p, b, d, limit, scale, strict) if send and j != omit else None
        for j, (p, b, d) in enumerate(
            zip(r["vwap" if average else "opening"], r["prev"], sides, strict=True)
        )
    ]
    n = sum(v is not None for v in fills)
    x = r["marks"][r["expiry"]]
    fees = scale * (
        (bp(fills[0], m, 1) if fills[0] else 0)
        + 3000 * q * sum(bool(p) for p in fills[1:])
    )
    delivery = scale * (
        (bp(x[0], m, 2) if fills[0] else 0)
        + 400 * q * sum(int(bool(fills[j]) and x[j] > 0) for j in (1, 2))
    )
    carry = r["carry"] if n else 0
    path = {}
    for day, mark in r["marks"].items():
        pnl = sum((mark[j] - v) * sides[j] * m for j, v in enumerate(fills) if v)
        path[day] = pnl - fees - (delivery + carry if day == r["expiry"] else 0)
    if n == 3:
        assert pnl == h * m * gap(fills, r["strike"])
    return {
        "sent": bool(send),
        "fills": fills,
        "n": n,
        "gross": pnl,
        "fees": fees,
        "delivery": delivery,
        "carry": carry,
        "net": pnl - fees - delivery - carry,
        "path": path,
    }


def enrich(r):
    for mode in "AB":
        limited = mode == "B"
        base = simulate(r, limited)
        base.update(
            double=simulate(r, limited, scale=2)["net"],
            strict=simulate(r, limited, strict=True)["net"],
            average=simulate(r, limited, average=True)["net"],
        )
        if base["n"] == 3:
            base["omit"] = [simulate(r, limited, omit=j)["net"] for j in range(3)]
        r[mode] = base
    r["oracle"] = None
    if r["openGap"]:
        opt = simulate(r, direction=1 if r["openGap"] > 0 else -1)
        if opt["n"] == 3:
            r["oracle"] = opt["net"]
    return r


def describe(rows, mode):
    balance = peak = 500000000
    dd = 0
    shortfall = 0
    legs = Counter()
    for r in rows:
        b = r[mode]
        if b["sent"] and balance < r["reserve"]:
            shortfall += 1
        for pnl in b["path"].values():
            value = balance + pnl
            peak = max(value, peak)
            dd = min(dd, value / peak - 1)
            if b["n"] and value < r["reserve"]:
                shortfall += 1
        balance += b["net"]
        legs[
            "".join(letter for letter, v in zip("FCP", b["fills"], strict=True) if v)
            or "-"
        ] += 1
    vals = [r[mode]["net"] for r in rows]
    worst = sorted(
        (p, r["ym"], j) for r in rows for j, p in enumerate(r[mode].get("omit", []))
    )
    stat = (
        test(np.array(vals, float)[:, None] / 100)
        if len(set(vals)) > 1
        else {"p": [1.0], "t": [None]}
    )
    filled = [r[mode] for r in rows if r[mode]["n"] == 3]
    partial = [r[mode] for r in rows if 0 < r[mode]["n"] < 3]
    return {
        "months": len(rows),
        "sent": sum(r[mode]["sent"] for r in rows),
        "full": len(filled),
        "partial": len(partial),
        "legs": dict(legs),
        "mean": mean(vals) / 100,
        "net": sum(vals) / 100,
        "complete": sum(z["net"] for z in filled) / 100,
        "broken": sum(z["net"] for z in partial) / 100,
        "wins": sum(p > 0 for p in vals),
        "worst": min(vals) / 100,
        "worstMonth": rows[vals.index(min(vals))]["ym"],
        "missing": worst[0] if worst else None,
        "dd": dd,
        "shortfall": shortfall,
        "p": stat["p"][0],
        "t": stat["t"][0],
        "drop3": mean(sorted(vals)[:-3]) / 100,
        "early": mean(r[mode]["net"] for r in rows if r["ym"] < "2501") / 100,
        "late": mean(r[mode]["net"] for r in rows if r["ym"] >= "2501") / 100,
        **{
            k: mean(r[mode][k] for r in rows) / 100
            for k in [
                "double",
                "strict",
                "average",
                "fees",
                "delivery",
                "carry",
                "gross",
            ]
        },
    }


def run():
    data = read("chains.json.gz")
    events = [
        enrich(prepare(k, y, days, ids, data[y])) for k, y, days, ids in contracts(data)
    ]
    stats = {
        k: describe([z for z in events if z["key"] == k[:3]], k[-1]) for k in RULES
    }
    p = 0
    for j, r in enumerate(sorted(stats.values(), key=lambda z: z["p"])):
        p = min(1, max(p, r["p"] * (len(stats) - j)))
        r["holm"] = p
        r["watch"] = bool(
            r["full"] >= 36
            and not r["partial"]
            and not r["shortfall"]
            and r["mean"] >= 100
            and (r["t"] or 0) >= 3
            and p <= 0.05
            and min(
                r[x]
                for x in [
                    "double",
                    "strict",
                    "average",
                    "drop3",
                    "early",
                    "late",
                    "net",
                ]
            )
            > 0
        )
    save("events.json.gz", events)
    save("results.json", stats)
    for k, r in stats.items():
        print(
            k,
            *[
                round(r[z], 2)
                for z in [
                    "months",
                    "sent",
                    "full",
                    "partial",
                    "mean",
                    "net",
                    "average",
                    "holm",
                ]
            ],
            r["legs"],
        )


if __name__ == "__main__":
    run()
