"""Brazilian odd-lot premium and next-session standard-lot performance."""

import gzip
import json
import math
import sys
from fractions import Fraction
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent


def inputs(path):
    days = list(map(int, (path / "calendar.txt").read_text().splitlines()))
    regular = pd.read_csv(path / "market.csv")
    odd = pd.read_csv(path / "odd.csv")
    keys = ["day", "security", "kind"]
    assert len(days) == 1943 and len(regular) == 599938 and days == sorted(set(days))
    assert not regular.duplicated(keys[:2]).any() and not odd.duplicated(keys[:2]).any()
    df = regular.merge(odd, on=keys, how="left", validate="one_to_one").sort_values(
        ["security", "day"]
    )
    df["i"] = df.day.map(dict(zip(days, range(len(days)))))
    df["spread"] = (df.amount / df.volume) / (df.amt / df.qty) - 1
    df["gross"] = np.where(df.hi > df.lo, df["last"] / df.op - 1, 0)
    df["fill"] = (df.hi > df.lo).astype(int)
    g = df.groupby("security", sort=False)
    history = g[["amt", "spread", "orders"]].transform(
        lambda s: s.shift().rolling(20).median()
    )
    df["base"] = history.spread
    df["flow"] = history.amt
    df["shock"] = (df.spread - df.base).round(12)
    eligible = (
        (df.i - g.i.shift(20) == 20)
        & (df.i < len(days) - 2)
        & df.shock.notna()
        & (df["last"] >= 500)
        & (df.hi > df.lo)
        & (history.amt >= 5e8)
        & (history.orders >= 50)
        & (df.orders >= 50)
    )
    pool = df.loc[
        eligible,
        ["i", "day", "security", "kind", "op", "last", "flow", "base", "shock"],
    ]
    assert pool.i.notna().all()
    return (
        pool,
        df.set_index(["i", "security"])[["fill", "gross", "spread"]].sort_index(),
        {
            "odd": len(odd),
            "joined": int(df.spread.notna().sum()),
            "eligible": len(pool),
            "stocks": pool.security.nunique(),
        },
    )


def choose(x, candidates, used):
    best = None
    for y in candidates:
        if y.security in used or y.kind != x.kind:
            continue
        lo, hi = sorted((int(x.flow * 2), int(y.flow * 2)))
        if hi > lo * 3:
            continue
        a = abs(x.last * y.op - y.last * x.op)
        b = x.op * y.op
        if 100 * a > b:
            continue
        key = (Fraction(a, b), Fraction(hi, lo), y.security)
        if best is None or key < best:
            best = key
    return best[-1] if best else None


def match(pool):
    rows = []
    for _, date in pool.groupby("day"):
        stocks = list(date.itertuples(index=False))
        controls = [x for x in stocks if abs(x.shock) < 0.001]
        for rule, sign in [("E1", 1), ("E2", -1)]:
            used = set()
            picks = sorted(
                [x for x in stocks if sign * x.shock >= 0.005],
                key=lambda x: (-abs(x.shock), x.security),
            )
            for x in picks[:5]:
                c = choose(x, controls, used)
                if c:
                    used.add(c)
                rows.append((x.day, x.i, rule, x.security, c, x.shock, x.base))
    return pd.DataFrame(
        rows, columns=["day", "i", "rule", "security", "control", "shock", "base"]
    )


def net(r, fill, fee=0.0015):
    return (r + 1) * (1 - fee) / (1 + fee) - 1 if fill else 0.0


def execute(pairs, book):
    d = pairs.loc[pairs.control.notna()].copy()
    for lag in [1, 2]:
        for key in ["security", "control"]:
            ix = pd.MultiIndex.from_arrays([d.i + lag, d[key]])
            a = book.reindex(ix)
            gross = a.gross.fillna(0).to_numpy()
            fill = a.fill.fillna(0).to_numpy()
            if lag == 1 and key == "security":
                d["gross"] = gross
                d["fills"] = fill
                d["net"] = [net(r, f) for r, f in zip(gross, fill)]
                d["doubleNet"] = [net(r, f, 0.003) for r, f in zip(gross, fill)]
                d["residual"] = a.spread.to_numpy() - d.base
            elif lag == 1:
                d["bench"] = gross
                d["benchFills"] = fill
                d["benchNet"] = [net(r, f) for r, f in zip(gross, fill)]
            elif key == "security":
                d["delay"] = [net(r, f) for r, f in zip(gross, fill)]
            else:
                d["delay"] -= gross
    d["diff"] = d.net - d.bench
    d["raw"] = d.gross - d.bench
    d["same"] = d.net - d.benchNet
    d["double"] = d.doubleNet - d.bench
    return d


def hac(series):
    x = np.array(series)
    n = len(x)
    avg = x.mean()
    c = x - avg
    variance = c @ c + 2 * sum(
        (1 - k / 21) * (c[k:] @ c[:-k]) for k in range(1, min(n, 21))
    )
    se = math.sqrt(variance) / n
    t = avg / se
    return {
        "t": float(t),
        "p": math.erfc(t / math.sqrt(2)) / 2,
        "ci": [avg - 1.96 * se, avg + 1.96 * se],
    }


def summary(d):
    daily = d.groupby("day")[
        [
            "shock",
            "gross",
            "net",
            "bench",
            "raw",
            "diff",
            "same",
            "residual",
            "double",
            "delay",
        ]
    ].mean()
    wealth = np.r_[1, (1 + daily.net).cumprod()]
    return dict(
        n=len(d),
        stocks=d.security.nunique(),
        days=len(daily),
        fills=int(d.fills.sum()),
        benchFills=int(d.benchFills.sum()),
        gapN=int(d.residual.count()),
        pairedShock=float(d[d.residual.notna()].groupby("day").shock.mean().mean()),
        **daily.mean().to_dict(),
        win=float((daily.net > 0).mean()),
        cumulative=wealth[-1] - 1,
        drawdown=float((wealth / np.maximum.accumulate(wealth) - 1).min()),
        trim=float(daily["diff"].nsmallest(len(daily) - 10).mean()),
        **hac(daily["diff"]),
    )


def run(path):
    pool, book, stats = inputs(path)
    pairs = match(pool)
    df = execute(pairs, book)
    rules = {}
    for rule, d in df.groupby("rule"):
        counts = d.security.value_counts().sort_index()
        top = counts.idxmax()
        signals = int((pairs.rule == rule).sum())
        rules[rule] = {
            "signals": signals,
            "coverage": len(d) / signals,
            "top": top,
            "topN": int(counts[top]),
            "main": summary(d),
            "pre": summary(d[d.day < 20200101]),
            "post": summary(d[d.day >= 20200101]),
            "recent": summary(d[d.day >= 20220101]),
            "exclude": summary(d[d.security != top]),
        }
    assert set(rules) == {"E1", "E2"}
    prev = 0.0
    for j, v in enumerate(sorted(rules.values(), key=lambda s: s["main"]["p"])):
        a = v["main"]
        prev = v["holm"] = min(1.0, max(prev, (2 - j) * a["p"]))
        v["observe"] = bool(
            a["days"] >= 300
            and a["n"] >= 500
            and v["coverage"] >= 0.6
            and all(
                v[k]["net"] > 0 and v[k]["diff"] > 0 for k in ["main", "pre", "post"]
            )
            and a["diff"] >= 0.001
            and a["t"] >= 3
            and prev <= 0.05
            and min(
                a["double"],
                a["delay"],
                a["trim"],
                v["exclude"]["diff"],
                a["cumulative"],
            )
            > 0
        )
    evidence = pairs.merge(df, how="left", on=list(pairs), validate="one_to_one")
    (HERE / "pairs.csv.gz").write_bytes(
        gzip.compress(
            evidence.to_csv(index=False, lineterminator="\n").encode(), mtime=0
        )
    )
    (HERE / "results.json").write_text(
        json.dumps({"stats": stats, "rules": rules}, indent=2, allow_nan=False) + "\n"
    )
    print(stats)


if __name__ == "__main__":
    run(Path(sys.argv[1]))
