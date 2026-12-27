"""Gold and silver sessions. Prices in yuan, results per order in basis points."""

import gzip
import itertools
import json
import sys
from datetime import date, timedelta
from decimal import ROUND_HALF_UP
from decimal import Decimal as D

import numpy as np
import pandas as pd
from fetch328 import PRODUCTS, P, dates, month

sys.path.insert(0, str(P.parent / "short-term-intraday-2026-12-28"))
from study327 import infer


def reason(p, d):
    prev = date.fromisoformat(p)
    diff = (date.fromisoformat(d) - prev).days
    if diff != 1 and not (diff == 3 and prev.weekday() == 4):
        return "holiday"
    if "20200203" <= p < "20200506":
        return "suspended"
    return "night"


def load(name):
    return json.loads(gzip.decompress((P / name).read_bytes()))


def grid(code, d):
    if code.startswith("AU"):
        return 1000, D(".05" if d < "20191210" else ".02")
    return 15, D(1)


def parse(rows, prev, d, code, daily):
    bars = {}
    p = date.fromisoformat(prev)
    _, tick = grid(code, d)
    for r in rows:
        hh = r[0][-5:]
        expected = (
            p
            if hh >= "21:00"
            else p + timedelta(1)
            if hh < "03:00"
            else date.fromisoformat(d)
        )
        assert r[0][:10] == expected.isoformat() and hh not in bars
        o, h, l, c, v = map(D, r[1:])
        assert v >= 0
        if v:
            assert 0 < l <= min(o, c) <= max(o, c) <= h and all(
                x % tick == 0 for x in (o, h, l, c)
            )
        bars[hh] = (o, h, l, c, v)
    assert list(bars) == sorted(bars, key=lambda t: (t < "21:00", t))
    live = [b for b in bars.values() if b[-1]]
    agg = [
        live[0][0],
        max(b[1] for b in live),
        min(b[2] for b in live),
        live[-1][3],
        sum(b[4] for b in live),
    ]
    match = [x == D(str(y)) for x, y in zip(agg, daily[d][code][:5], strict=True)]
    vol = int(daily[prev][code][4])
    has = reason(prev, d) == "night"
    times = [f"21:{i:02}" for i in range(0, 30, 5)]
    assert all(t in bars for t in times) == has
    sign = 0
    empty = False
    if has:
        first, last = bars["21:00"], bars["21:25"]
        empty = not (first[4] and last[4])
        if not empty:
            sign = int(last[3] > first[0]) - int(last[3] < first[0])
    return bars, {
        "day": d,
        "prev": prev,
        "code": code,
        "session": reason(prev, d),
        "count": len(rows),
        "prevVol": vol,
        "sign": sign,
        "empty": empty,
        "strict": all(match),
        **dict(
            zip(["openOK", "highOK", "lowOK", "closeOK", "volOK"], match, strict=True)
        ),
    }


def trade(code, d, side, a, b, ref, worst=False):
    k, tick = grid(code, d)
    assert b[4] > 0
    u, v = a[0], b[0]
    if worst:
        u, v = (a[1], b[2]) if side > 0 else (a[2], b[1])

    def fee(px):
        return (px * k / 10000).quantize(D(".01"), rounding=ROUND_HALF_UP)

    took = bool(a[4])
    gross = (v - u) * k * side if took else D(0)
    pay = (fee(u) + fee(v)) if took else D(0)
    slip = tick * k * 4 if took else D(0)
    net = gross - pay - slip

    def bp(n):
        return float(10000 * n / (u * k)) if took else 0

    def flag(r):
        return r[1] == r[2] and abs(r[0] - ref) * 100 >= ref * 3

    return {
        "entry": float(u),
        "exit": float(v),
        "fill": took,
        "blocked": took and (flag(a) or flag(b)),
        "exposure": side * int(took),
        "gross": bp(gross),
        "feeOnly": bp(gross - pay),
        "commission": float(pay),
        "slip": float(slip),
        "net": bp(net),
        "double": bp(gross - 2 * (pay + slip)),
        "fixed": bp(net + (tick - D(".02")) * k * 4 if k == 1000 else net),
        "pnl": float(net),
    }


def panels():
    daily = load("daily.json.gz")
    raw = load("bars.json.gz")
    panel = []
    orders = []
    for prev, d in itertools.pairwise(dates()):
        codes = [p + month(d) for p in PRODUCTS]
        pairs = {c: parse(raw[c + "-" + d], prev, d, c, daily) for c in codes}
        gold, silver = (pairs[c][1] for c in codes)
        split_signs = (
            gold["sign"] * silver["sign"] < 0
            and min(gold["prevVol"], silver["prevVol"]) >= 1000
        )
        for c, (bars, m) in pairs.items():
            panel.append(m)
            if m["prevVol"] < 1000:
                continue
            a, b, lateA, lateB, e, f = [
                bars[t] for t in ["14:30", "14:50", "14:35", "14:55", "14:00", "14:20"]
            ]
            ref = D(str(daily[d][c][5]))
            for source, (_, s) in pairs.items():
                if s["prevVol"] < 1000 or not s["sign"]:
                    continue
                for direction in (1, -1):
                    side = s["sign"] * direction
                    key = (
                        c[:2]
                        + "_"
                        + ("S" if c == source else "X")
                        + ("T" if direction == 1 else "R")
                    )
                    r = trade(c, d, side, a, b, ref)
                    late = trade(c, d, side, lateA, lateB, ref)
                    worst = trade(c, d, side, a, b, ref, True)
                    orders.append(
                        {
                            "key": key,
                            "day": d,
                            "code": c,
                            "source": source,
                            "direction": side,
                            "different": split_signs,
                            "strict": s["strict"] and m["strict"],
                            "monday": date.fromisoformat(d).weekday() == 0,
                            **r,
                            "late": late["net"],
                            "lateBlocked": late["blocked"],
                            "worst": worst["net"],
                            "market": float(10000 * (b[0] / a[0] - 1)) if a[4] else 0,
                            "earlier": float(10000 * side * (f[0] / e[0] - 1))
                            if e[4] and f[4]
                            else None,
                        }
                    )
    return pd.DataFrame(panel), pd.DataFrame(orders)


def evaluate(g, cal, starts):
    d = g.set_index("day")
    assert d.index.is_unique
    a, b = d.exposure.mean(), d.market.mean()
    diffs = {
        "net": d.net,
        "direction": d.net - a * d.market - b * (d.exposure - a),
        "earlier": (d.net - d.earlier).dropna(),
    }
    tests = {}
    for name, x in diffs.items():
        w = cal.isin(x.index).astype(float)
        z = (x - x.mean()).reindex(cal, fill_value=0).to_numpy()
        tests[name] = infer(z, x.mean(), w, starts) | {"n": len(x)}
    masks = {
        "pre": d.index < "20210101",
        "post": d.index >= "20210101",
        "monday": d.monday,
        "rest": ~d.monday,
        "strict": d.strict,
        "different": d.different,
        "long": d.direction > 0,
        "short": d.direction < 0,
    }
    split = {k: {"n": int(v.sum()), "mean": d[v].net.mean()} for k, v in masks.items()}
    nav = 3e6 + d.pnl.cumsum()
    return {
        "n": len(d),
        "fills": int(d["fill"].sum()),
        "blocked": int(d.blocked.sum()),
        "lateBlocked": int(d.lateBlocked.sum()),
        "test": tests,
        "p": max(t["p"] for t in tests.values()),
        "trim": d.drop(d.net.nlargest(10).index).net.mean(),
        "split": split,
        "means": d[["gross", "feeOnly", "net", "double", "fixed", "late", "worst"]]
        .mean()
        .to_dict(),
        "end": nav.iloc[-1],
        "min": nav.min(),
        "dd": (nav / nav.cummax().clip(lower=3e6) - 1).min(),
        "win": (d.net > 0).mean(),
    }


def main():
    p, g = panels()
    cal = pd.Index(dates()[1:])
    starts = np.random.default_rng(328).integers(
        0, len(cal), (9999, (len(cal) + 20) // 21)
    )
    tests = {k: evaluate(h, cal, starts) for k, h in g.groupby("key")}
    high = 0
    assert len(tests) == 8
    for i, r in enumerate(sorted(tests.values(), key=lambda z: z["p"])):
        high = max(high, min(1, r["p"] * (8 - i)))
        r["holm"] = high
        r["watch"] = bool(
            high <= 0.05
            and r["n"] >= 500
            and not r["blocked"]
            and r["min"] > 0
            and r["fills"] == r["n"]
            and all(
                t["mean"] >= 1 and t["t"] >= 3 and t["n"] == r["n"]
                for t in r["test"].values()
            )
            and all(
                r["split"][k]["n"] >= 200 and r["split"][k]["mean"] > 0
                for k in ["pre", "post"]
            )
            and min(
                r["means"]["double"],
                r["means"]["late"],
                r["trim"],
                r["split"]["strict"]["mean"],
            )
            > 0
        )
    info = {}
    for m, h in p.groupby(p.code.str[:2]):
        a = h[h.session == "night"]
        info[m] = {
            "sessions": h.session.value_counts().to_dict(),
            "zero": int(a["empty"].sum()),
            "flat": int(((a.sign == 0) & ~a["empty"]).sum()),
            "low": int((a.prevVol < 1000).sum()),
            "half": int(
                ((a.prev < "20200101") & (a.prevVol >= 1000) & (a.prevVol < 2000)).sum()
            ),
            "incomplete": int((a["count"] != 111).sum()),
            **a[["openOK", "highOK", "lowOK", "closeOK", "volOK", "strict"]]
            .sum()
            .to_dict(),
        }
    for k, df in [("panel", p), ("orders", g)]:
        df.to_csv(
            P / (k + ".csv.gz"), index=False, compression={"method": "gzip", "mtime": 0}
        )
    (P / "results.json").write_text(
        json.dumps(
            {"stats": info, "tests": tests}, indent=2, allow_nan=False, default=float
        )
        + "\n"
    )
    print(info)
    for k, r in tests.items():
        print(
            k,
            r["n"],
            r["blocked"],
            *(round(v, 3) for v in r["means"].values()),
            r["holm"],
            r["watch"],
        )


if __name__ == "__main__":
    main()
