"""Attribute archived P&L without replacing a single skipped winner."""

from collections import Counter

import numpy as np
import pandas as pd
from account196 import calendars
from market196 import HERE, read, write


def profile(x):
    a = np.sort(np.array(x, dtype=float))[::-1]
    total = a.sum()
    hits = np.flatnonzero(a.cumsum() >= total - 1e-7)
    return {
        "profit": total,
        "top": a[0],
        "top5": a[:5].sum(),
        "top10": a[:10].sum(),
        "ex5": a[5:].sum(),
        "ex10": a[10:].sum(),
        "to_zero": int(hits[0] + 1) if total > 0 else 0,
    }


def bounds(x, days):
    v = x.reindex(days)
    n = len(days)
    idx = np.random.default_rng(196).integers(0, n, (9999, (n + 20) // 21))
    high = idx + 21
    high[:, -1] = idx[:, -1] + (n - 1) % 21 + 1

    def agg(a):
        cum = np.cumsum(np.r_[0.0, a, a[:20]])
        return (cum[high] - cum[idx]).sum(axis=1)

    counts = agg(v.notna().to_numpy(dtype=float))
    totals = agg(v.fillna(0).to_numpy())
    return np.quantile(totals[counts > 0] / counts[counts > 0], [0.025, 0.975]).tolist()


def summarize(tab, ds):
    g = tab.copy()
    g["net"] = g.pnl / g.cost
    g["year"] = g.date.str[:4]
    g["win"] = g.net > 0
    by_year = g.groupby("year").pnl.sum()
    part = {
        "n": len(g),
        "dates": g.date.nunique(),
        "winners": int(g.win.sum()),
        "median": g.net.median(),
        "worst": g.net.min(),
        "trade": profile(g.pnl),
        "day": profile(g.groupby("date").pnl.sum()),
        "profit_year": by_year.to_dict(),
        "ex_year": (g.pnl.sum() - by_year).to_dict(),
        "paid": g.cost.sum(),
        "distance": np.mean(g.distance.to_list(), axis=0).tolist(),
        "failures": int(g.failures.sum()),
        "failures_matched": int((g.matched != g.matched_mark).sum()),
        "pool": g.pool.mean(),
        "depth": g.depth.mean(),
        "mean_fill": (g.wide_fill / g.pool).mean(),
        "matched_fill": g.matched_fill.mean() / 5,
    }
    for h in ("wide", "matched", "wide_mark", "matched_mark"):
        pair = g.dropna(subset=[h])
        days = pair.groupby("date")[["net", h]].mean()
        diff = days.net - days[h]
        part[h] = {
            "n": len(pair),
            "days": len(days),
            "net": days.net.mean(),
            "mean": days[h].mean(),
            "excess": diff.mean(),
            "gross_amount": (pair.cost * pair[h]).sum(),
            "excess_amount": (pair.pnl - pair.cost * pair[h]).sum(),
            "trim": diff.sort_values().iloc[:-10].mean(),
            "ci": bounds(diff, ds),
            "year": diff.groupby(diff.index.str[:4]).mean().to_dict(),
        }
    return part


def analyze():
    trades = read(HERE / "trades.json.gz")
    table = pd.DataFrame([x for x in trades if "buy" in x])
    assert table.matched.notna().all()
    book = read(HERE / "book.json.gz")
    out = {}
    for key, ds in calendars().items():
        acct = book[key]["15"]
        orders = pd.DataFrame(acct["orders"])
        merged = orders.merge(
            table, on=["date", "entry", "end", "code", "venue"], validate="1:1"
        )
        assert len(merged) == len(orders)
        metrics = {
            label: summarize(
                merged if label == "total" else merged[merged.venue == label], ds
            )
            for label in ["total", "11", "12"]
        }
        levels = pd.Series({d: v for d, _, _, v in acct["path"]})
        yearly = levels.groupby(levels.index.str[:4]).last()
        metrics["calendar_returns"] = (
            yearly / yearly.shift(1, fill_value=1e6) - 1
        ).to_dict()
        metrics["fees"] = {fee: entry["summary"] for fee, entry in book[key].items()}
        metrics["fees"]["15"]["no_winner_count"] = int((orders.pnl <= 0).sum())
        out[key] = metrics
        if key == "all":
            merged["net"] = merged.pnl / merged.cost
            merged["vs_same"] = merged.net - merged.matched
            merged["vs_market"] = merged.net - merged.wide
            merged["other_contribution"] = merged.cost * merged.wide
            merged["same_contribution"] = merged.cost * merged.matched
            merged[
                [
                    *orders.columns,
                    "net",
                    "stage",
                    "pool",
                    "wide",
                    "wide_mark",
                    "matched",
                    "matched_mark",
                    "vs_market",
                    "vs_same",
                    "other_contribution",
                    "same_contribution",
                ]
            ].to_csv(HERE / "pnl.csv", index=False)
            pd.DataFrame(
                acct["path"], columns=["day", "cash", "bonds", "total"]
            ).to_csv(HERE / "nav.csv", index=False)
            pd.DataFrame(
                [
                    {
                        "date": x["date"],
                        "listing": x["code"],
                        "peer": k,
                        "matched": k in x["controls"],
                        **r,
                    }
                    for x in trades
                    for k, r in x.get("failed", {}).items()
                ]
            ).to_csv(HERE / "failed.csv", index=False)
    print(Counter(k for r in trades for k in r.get("failed", {})))
    write(HERE / "results.json", out)


if __name__ == "__main__":
    analyze()
