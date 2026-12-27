"""Same-second depth diagnostic for previously frozen carry orders. No signal search."""

import gzip
import json
from collections import deque

import pandas as pd
from fetch322 import HERE, orders
from seconds322 import SCALE

MODES = ("ideal", "bar", "second", "active", "ticket")
COINS = ("BTC", "ETH", "BCH", "XRP")


def lot(coin):
    return 1 if coin == "XRP" else 1000


def prior_bars():
    out = {}
    for name in ("funding", "funding-risk"):
        p = HERE.parent / ("short-term-" + name + "-2026-12-27")
        with gzip.open(p / "bars.csv.gz", "rt") as f:
            for line in f:
                coin, kind, ts, v, q = line.strip().split(",")
                if kind not in ("spot", "perp") or int(ts) % 86400000 != 17 * 3600000:
                    continue
                day = pd.Timestamp(int(ts), unit="ms").date().isoformat()
                out[f"{coin}-{day}-{kind[0]}"] = float(v), float(q)
    return out


def load(source):
    raw = pd.read_csv(source)
    values = {}
    comparisons = []
    bars = prior_bars()
    for key, d in raw.groupby("key"):
        assert d.second.is_unique and d.second.is_monotonic_increasing
        panel = d.set_index("second").drop(columns="key")
        values[key] = panel
        first = panel[panel.index < 300].sum()
        v = (first.buyAtoms + first.sellAtoms) / SCALE
        q = first.buyQuote + first.sellQuote
        a, b = bars[key]
        comparisons.append(
            {
                "key": key,
                "qty": v,
                "quote": q,
                "barQty": a,
                "barQuote": b,
                "qtyDeltaBp": (v / a - 1) * 10000,
                "quoteDeltaBp": (q / b - 1) * 10000,
                "priceDeltaBp": ((q / v) / (b / a) - 1) * 10000,
            }
        )
    return values, comparisons, bars


def leg(df, side, mode):
    if mode in ("active", "ticket"):
        atoms = df[side + "Atoms"]
        quote = df[side + "Quote"]
    else:
        atoms = df.buyAtoms + df.sellAtoms
        quote = df.buyQuote + df.sellQuote
    result = pd.DataFrame({"atoms": atoms, "value": quote})
    if mode == "bar":
        result = result.groupby(result.index // 300 * 300).sum()
    return result[result.atoms > 0]


def fills(coin, day, mode, limit, opening, values, bars):
    if not limit:
        return []
    key = coin + "-" + day + "-"
    if mode == "ideal":

        def price(m):
            v, q = bars[key + m]
            return q / v

        return [(0, limit, price("s"), price("p"))]
    s = leg(values[key + "s"], "buy" if opening else "sell", mode)
    p = leg(values[key + "p"], "sell" if opening else "buy", mode)
    ticks = s.join(p, how="inner", lsuffix="S", rsuffix="P").sort_index()
    result = []
    factor = lot(coin)
    for r in ticks.itertuples():
        size = min(limit, min(r.atomsS, r.atomsP) // (SCALE * 100 // factor))
        if size == 0:
            continue
        spot = r.valueS * SCALE / r.atomsS
        perp = r.valueP * SCALE / r.atomsP
        if mode == "ticket" and min(spot, perp) * size / factor < 100 - 1e-9:
            continue
        result.append((int(r.Index), int(size), spot, perp))
        limit -= size
        if not limit:
            break
    return result


def charge(buys, sells, initial, plan):
    opened = deque((t, size) for t, size, *_ in buys)
    cost = 0
    for end, count, *_ in sells:
        while count:
            start, available = opened.popleft()
            filled = min(available, count)
            years = (10 + (end - start) / 86400) / 365.25
            cost += initial * filled / plan * (1.04**years - 1)
            if filled < available:
                opened.appendleft((start, available - filled))
            count -= filled
    return cost


def replay(coin, r, mode, values, bars, log):
    factor = lot(coin)
    n = round(float(r["quantity"]) * factor)
    assert abs(n / factor - float(r["quantity"])) < 1e-9
    buys = fills(coin, r["date"], mode, n, True, values, bars)
    qty = sum(x[1] for x in buys)
    sells = fills(coin, r["exit"], mode, qty, False, values, bars)
    leftover = qty - sum(x[1] for x in sells)
    basis = fees = 0
    for direction, events in [(1, buys), (-1, sells)]:
        for t, size, s, p in events:
            basis += direction * (p - s) * size / factor
            fees += (s * 0.00115 + p * 0.00065) * size / factor
            log.append([coin, r["date"], mode, direction, t, size / factor, s, p])
    income = float(r["funding"]) * qty / n
    pnl = basis + income - fees
    cost = charge(buys, sells, float(r["initial"]), n)
    if mode == "ideal":
        assert abs(pnl - float(r["pnl"])) < 1e-7
    return {
        "coin": coin,
        "date": r["date"],
        "exit": r["exit"],
        "mode": mode,
        "plan": n / factor,
        "size": qty / factor,
        "ratio": qty / n,
        "unclosed": leftover / factor,
        "openSlots": len(buys),
        "closeSlots": len(sells),
        "openLast": buys[-1][0] if buys else None,
        "closeLast": sells[-1][0] if sells else None,
        "funding": income,
        "basis": basis if not leftover else None,
        "fees": fees,
        "net": pnl if not leftover else None,
        "cost": cost if not leftover else None,
        "after": pnl - cost if not leftover else None,
    }


def summarize(rows):
    def total(field):
        return sum(r[field] for r in rows)

    complete = total("unclosed") == 0
    no_trade = sum(r["size"] == 0 for r in rows)
    return {
        "n": len(rows),
        "full": sum(r["ratio"] == 1 for r in rows),
        "skipped": no_trade,
        "meanFill": total("ratio") / len(rows),
        "volumeFill": total("size") / total("plan"),
        "unclosed": total("unclosed"),
        "exitsAfter300": sum((r["closeLast"] or 0) >= 300 for r in rows),
        "lastSecond": max((r["closeLast"] or 0) for r in rows),
        "windows": total("openSlots") + total("closeSlots"),
        **{
            k: total(k) if complete else None
            for k in ["net", "funding", "basis", "fees", "cost", "after"]
        },
        "dropBest": total("after") - max(r["after"] for r in rows)
        if complete
        else None,
    }


def main(source=HERE / "seconds.csv.gz", prefix=""):
    values, checks, bars = load(source)
    log = []
    rows = [replay(c, r, m, values, bars, log) for c, r in orders() for m in MODES]
    result = {
        c: {
            m: summarize([r for r in rows if r["coin"] == c and r["mode"] == m])
            for m in MODES
        }
        for c in COINS
    }
    for c, v in result.items():
        for m, x in v.items():
            print(
                c,
                m,
                *(
                    round(x[k], 4) if x[k] is not None else "-"
                    for k in [
                        "full",
                        "skipped",
                        "meanFill",
                        "unclosed",
                        "lastSecond",
                        "net",
                        "after",
                        "dropBest",
                    ]
                ),
            )
    (HERE / (prefix + "results.json")).write_text(
        json.dumps(
            {"summary": result, "orders": rows, "checks": checks},
            indent=2,
            allow_nan=False,
        )
        + "\n"
    )
    df = pd.DataFrame(
        log,
        columns=["coin", "date", "mode", "direction", "second", "qty", "spot", "perp"],
    )
    (HERE / (prefix + "fills.csv.gz")).write_bytes(
        gzip.compress(df.to_csv(index=False).encode(), mtime=0)
    )


if __name__ == "__main__":
    main()
