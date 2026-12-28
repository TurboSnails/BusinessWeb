"""Compare three ways to fill a pre-existing ETF order. Savings are positive."""

import gzip
import json
import math
from functools import partial

import numpy as np
import pandas as pd
from fetch344 import SYMBOLS, P, select, source
from study278 import fee, qty


def money(close, op, shares, ratio, cash, k, entry, exit_):
    units = shares * ratio
    bought = math.ceil(units / 100 - 1e-9) * 100
    base = shares * close
    raw = base - units * op - shares * cash
    delta = bought * op * 0.0008 - base * 0.0005
    friction = fee(entry, k) + fee(exit_, k)
    future = (exit_ - entry) * k
    net = raw + future - delta - friction
    bp = 1e4 / base
    assert max(base * 1.001, op * bought * 1.002, entry * k + friction) < 3e6
    return {
        "shares": shares,
        "bought": bought,
        "value": base,
        "raw": raw * bp,
        "wait": (raw - delta) * bp,
        "future": future * bp,
        "cost": friction * bp,
        "net": net * bp,
        "yuan": net,
        "double": (net - delta - friction) * bp,
        "tick": (net - bought * 0.001 * 1.0008) * bp,
    }


def check_bar(b, day, k):
    o, h, l, c, v, money = b
    assert day["low"] <= l <= min(o, c) <= max(o, c) <= h <= day["high"]
    assert v > 0 and v <= day["volume"] and l - 1e-6 <= money / v / k <= h + 1e-6


def panel():
    s, days, cash, split, f, _, _ = source()
    bars = json.loads(gzip.decompress((P / "bars.json.gz").read_bytes()))
    rows = []
    for prev, d, n, c, ok in select(days, f):
        assert ok
        symbol = c[:2]
        idx, etf, k = SYMBOLS[symbol]
        e = s[etf]
        ix = s[idx]
        a = f[c][d]
        b = f[c][n]
        assert b["pre_settle"] == a["settle"]
        earlier = split.get((etf, prev), 1)
        ratio = split.get((etf, d), 1)
        shares = qty(ix[prev][1] * earlier, k, e[prev][1])
        if earlier != 1:
            shares = math.floor(ix[prev][1] * k * earlier / e[prev][1] / 100) * 100
        close = e[d][1]
        op = e[n][0]
        dividend = cash.get((etf, n), 0)
        ref = e[prev][1] / earlier - cash.get((etf, d), 0)
        last, first, late = [
            list(map(float, bars[c + "-" + day][t]))
            for day, t in [(d, "14:55"), (n, "09:30"), (n, "09:35")]
        ]
        for bar, day in [(last, a), (first, b), (late, b)]:
            check_bar(bar, day, k)
        assert e[d][4] > 0 and e[n][4] > 0
        blocked = []
        if close >= ref * 1.095:
            blocked.append("close")
        if op >= (close / ratio - dividend) * 1.095:
            blocked.append("open")
        if last[0] >= a["pre_settle"] * 1.095:
            blocked.append("entry")
        if b["open"] <= a["settle"] * 0.905:
            blocked.append("exit")

        out = partial(money, close, op, shares, ratio, dividend, k)

        regular = out(last[0], b["open"])
        scale = k * 10000 / regular["value"]
        rows.append(
            dict(
                symbol=symbol,
                day=d,
                next=n,
                contract=c,
                close=close,
                op=op,
                dividend=dividend,
                split=ratio,
                adjusted=earlier != 1 or ratio != 1,
                entry=last[0],
                exit=b["open"],
                flag=" ".join(blocked),
                match=last[3] == a["close"] and first[0] == b["open"],
                **regular,
                late=out(last[0], late[0])["net"],
                bad=out(last[1], min(first[2], b["open"]))["net"],
                spot=(ix[n][0] - ix[d][1]) * scale,
                tail=(a["close"] - last[0]) * scale,
                night=(b["open"] - a["close"]) * scale,
                reduction=abs(regular["wait"]) - abs(regular["net"]),
            )
        )
    return pd.DataFrame(rows)


def inference(x, start):
    x = np.asarray(x)
    n = len(x)
    mean = x.mean()
    z = x - mean
    s = z @ z + 2 * sum((1 - i / 21) * (z[i:] @ z[:-i]) for i in range(1, 21))
    acc = np.r_[0, np.cumsum(np.r_[z, z[:21]])]
    length = np.minimum(21, n - np.arange(start.shape[1]) * 21)
    sim = (acc[start + length] - acc[start]).sum(1) / n
    return {
        "mean": mean,
        "t": mean * n / math.sqrt(max(s, 1e-20)),
        "p": float((1 + np.sum(sim >= mean)) / (1 + len(sim))),
    }


def tail(x):
    return -np.mean(np.sort(x)[: math.ceil(0.05 * len(x))])


def analyze(g, start):
    g = g.reset_index(drop=True)
    pre = g.day < "2023"
    worst = g.loc[g.net.idxmin()]
    stats = {col: inference(g[col], start) for col in ["net", "reduction"]}
    a = g.nsmallest(math.ceil(0.05 * len(g)), "wait")
    summaries = {
        col: {
            "mean": g[col].mean(),
            "abs": g[col].abs().mean(),
            "loss": tail(g[col]),
            "worst": g[col].min(),
            "same": g.loc[a.index, col].mean(),
            "positive": int((g[col] > 0).sum()),
        }
        for col in ["wait", "net", "late", "double", "tick", "bad"]
    }
    return {
        "n": len(g),
        "start": g.day.iloc[0],
        "end": g.next.iloc[-1],
        "match": int(g.match.sum()),
        "missing": 0,
        "blocks": int(g.flag.ne("").sum()),
        "test": stats,
        "p": max(y["p"] for y in stats.values()),
        "scenarios": summaries,
        "early": int(pre.sum()),
        "before": g[pre].net.mean(),
        "after": g[~pre].net.mean(),
        "trim": np.sort(g.net)[:-10].mean(),
        "noSplit": g[~g.adjusted].net.mean(),
        "avg": g[["raw", "future", "cost", "tail", "night", "spot", "yuan"]]
        .mean()
        .to_dict(),
        "worst": worst.to_dict(),
        "byYear": {
            y: {
                "n": len(z),
                "wait": z.wait.mean(),
                "net": z.net.mean(),
                "absDiff": z.reduction.mean(),
                "double": z.double.mean(),
                "late": z.late.mean(),
            }
            for y, z in g.groupby(g.day.str[:4])
        },
    }


def holm(results):
    bound = 0
    for i, r in enumerate(sorted(results.values(), key=lambda r: r["p"])):
        bound = max(bound, min(1, (len(results) - i) * r["p"]))
        r["holm"] = bound
        q = r["scenarios"]
        r["watch"] = bool(
            r["n"] >= 500
            and min(r["early"], r["n"] - r["early"]) >= 50
            and not r["blocks"]
            and not r["missing"]
            and all(z["mean"] >= 1 and z["t"] >= 3 for z in r["test"].values())
            and bound <= 0.05
            and min(
                r["before"],
                r["after"],
                r["trim"],
                q["double"]["mean"],
                q["late"]["mean"],
                q["tick"]["mean"],
            )
            > 0
            and q["net"]["loss"] < q["wait"]["loss"]
        )


def main():
    g = panel()
    assert not g.duplicated(["symbol", "day"]).any()
    (P / "orders.csv.gz").write_bytes(
        gzip.compress(g.to_csv(index=False, float_format="%.10f").encode(), mtime=0)
    )
    results = {}
    for key, sub in g.groupby("symbol"):
        n = len(sub)
        starts = np.random.default_rng(344).integers(n, size=(9999, math.ceil(n / 21)))
        results[key] = analyze(sub, starts)
    holm(results)
    (P / "results.json").write_text(
        json.dumps(results, indent=2, allow_nan=False) + "\n"
    )
    for k, v in results.items():
        print(k, v["n"], v["match"], v["test"], v["holm"], v["watch"])
    print(g[g.flag.ne("")][["day", "contract", "flag"]])


if __name__ == "__main__":
    main()
