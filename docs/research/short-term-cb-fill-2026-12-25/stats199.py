"""Summarize returns by listing date. Calendar blocks keep zero-opportunity dates."""

import numpy as np
import pandas as pd

from fetch199 import AUDIT, HERE, START, read, write

# isort: split
from account196 import calendars

from replay199 import SCENARIOS


def ci(daily, days):
    assert daily.index.isin(days).all()
    vals = daily.reindex(days)
    n = len(days)
    starts = np.random.default_rng(199).integers(0, n, (9999, (n + 20) // 21))
    ends = starts + 21
    ends[:, -1] = starts[:, -1] + (n - 1) % 21 + 1

    def draws(x):
        y = np.cumsum(np.r_[0.0, x, x[:20]])
        return (y[ends] - y[starts]).sum(axis=1)

    counts = draws(vals.notna().to_numpy(float))
    keep = counts > 0
    return np.quantile(
        draws(vals.fillna(0.0).to_numpy())[keep] / counts[keep], [0.025, 0.975]
    ).tolist()


def paired(a, days):
    keys = [case + str(fee) for case in SCENARIOS for fee in (15, 30)]
    g = a.groupby("date")[keys].mean()
    stats = {
        "orders": len(a),
        "dates": len(g),
        "average": g.mean().to_dict(),
        "profit": {k: a[k + "_pnl"].sum() for k in keys},
        "fills": {c: int(a[c + "_filled"].sum()) for c in SCENARIOS},
    }
    missed = a.both_filled == False
    stats["missed"] = -a[missed].base15_pnl.sum()
    stats["matched_buy"] = (a[~missed].buy15_pnl - a[~missed].base15_pnl).sum()
    stats["matched_sell"] = (a[~missed].sell15_pnl - a[~missed].base15_pnl).sum()
    assert (
        abs(
            sum(stats[k] for k in ["missed", "matched_buy", "matched_sell"])
            - stats["profit"]["both15"]
            + stats["profit"]["base15"]
        )
        < 1e-5
    )
    diff = g.both15 - g.base15
    stats["diff"] = diff.mean()
    stats["ci"] = ci(diff, days)
    stats["both_ci"] = ci(g.both15, days)
    stats["diff_buy"] = (g.buy15 - g.base15).mean()
    stats["diff_sell"] = (g.sell15 - g.base15).mean()
    return stats


def quality(v):
    check = {}
    for a, b in [
        ("daily_open", "qq_open"),
        ("daily_close", "qq_close"),
        ("daily_close", "close_1500"),
        ("daily_close", "last_close"),
        ("daily_open", "bar_open"),
    ]:
        diff = (v[a] - v[b]).abs()
        check[b] = {
            "n": int(diff.count()),
            "different": int((diff > 0.00100001).sum()),
            "max": diff.max(),
        }
    check.update(
        outside=int(v.outside.sum()),
        max_vol_diff=(v.daily_volume - v.qq_volume).abs().max(),
        extra=int((v.extra > 0).sum()),
    )
    for k, x in v.groupby("leg"):
        u = x.share.dropna()
        check[k] = {
            "n": len(u),
            "median": u.median(),
            "max": u.max(),
            "counts": [int((u > t).sum()) for t in [0.01, 0.05, 0.10]],
        }
    return check


def main():
    trades = pd.read_csv(HERE / "trades.csv", dtype={"code": str, "venue": str})
    coverage = pd.read_csv(HERE / "coverage.csv", dtype={"code": str})
    results = {}
    bars = read(HERE / "bars.json.gz")
    for m, start in START.items():
        group = trades[trades.minutes == m]
        a = group[group.used]
        lost = group[~group.used]
        z = coverage[(coverage.minutes == m) & (coverage.code.isin(a.code))]
        days = [d for d in calendars()["later"] if d >= start]
        quality_all = quality(coverage[coverage.minutes == m])
        out = {
            "n": len(group),
            "missing": lost.code.tolist(),
            "lost_profit": lost.orig_pnl.sum(),
            "original_profit": group.orig_pnl.sum(),
            "quality": quality_all,
            "paired_volume": quality(z),
        }
        groups = {
            "all": a,
            "complete": a[a.full],
            "trim": a.drop(index=a.nlargest(5, "orig_pnl").index),
        }
        groups.update({v: x for v, x in a.groupby("venue")})
        out["samples"] = {k: paired(x, days) for k, x in groups.items()}
        out["grid"] = {}
        for fine in START:
            if fine >= m:
                continue
            pairs = [
                (x[1][1], bars[str(fine)][k]["days"][d][m // fine][1])
                for k, row in bars[str(m)].items()
                if k in bars[str(fine)]
                for d, x in row["days"].items()
            ]
            out["grid"][str(fine)] = {
                "n": len(pairs),
                "same": sum(x == y for x, y in pairs),
            }
        results[str(m)] = out
        print(m, quality_all, out["paired_volume"]["end"])
        for k, x in out["samples"].items():
            print(
                k,
                x["orders"],
                x["dates"],
                x["fills"]["both"],
                *[
                    round(100 * x["average"][c], 4)
                    for c in [
                        "base15",
                        "buy15",
                        "sell15",
                        "both15",
                        "adverse15",
                        "both30",
                    ]
                ],
                *[round(100 * r, 4) for r in [x["diff"], *x["ci"], *x["both_ci"]]],
            )
        x = out["samples"]["all"]
        print(x["profit"], x["missed"], x["matched_buy"], x["matched_sell"])
    books = read(HERE / "books.json.gz")
    original = read(AUDIT / "book.json.gz")["later"]
    results["accounts"] = {
        f: {"original": original[f]["summary"]}
        | {k: b["summary"] for k, b in v.items()}
        for f, v in books.items()
    }
    write(HERE / "results.json", results)


if __name__ == "__main__":
    main()
