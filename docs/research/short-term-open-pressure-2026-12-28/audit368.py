"""Independent chronological replay with Decimal amounts. Diagnostics are not selection rules."""

import json
import sys
from collections import defaultdict
from decimal import ROUND_CEILING, ROUND_FLOOR
from decimal import Decimal as D
from pathlib import Path
from statistics import mean, median

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
SOURCE = HERE.parent / "short-term-volume-delivery-2026-12-28"
sys.path.insert(0, str(SOURCE))
from download367 import ROOT


def check_universe(orders):
    prior = pd.read_parquet(SOURCE / "features.parquet", columns=["i", "code"])
    dates = json.loads((SOURCE / "sources.json").read_text())["calendar"]
    raw = pd.read_parquet(ROOT / "raw.parquet")
    close = raw.close.unstack().reindex(dates)
    vol = raw.turnover.unstack().reindex(dates)
    for i, g in prior.groupby("i"):
        valid = [
            c
            for c in g.code
            if not any(p in c for p in ["ETF", "BEES", "NIFTY", "SETFGOLD"])
            and close.at[dates[i], c] >= 100
        ]
        tab = vol.loc[dates[i - 20 : i], valid].to_numpy().T
        alt = sorted(
            (
                (-median(round(x * 100) for x in v), c)
                for c, v in zip(valid, tab, strict=True)
            )
        )[:100]
        o = orders[orders.i == i]
        assert o.code.tolist() == [c for _, c in alt]
        assert o.day.unique().tolist() == [dates[i + 1]]
        for k in ["open", "high", "low", "close", "last"]:
            assert (
                list((raw.loc[dates[i + 1], k].reindex(o.code).fillna(0) * 100).round())
                == o[k].tolist()
            )


def replay(orders):
    daily = pd.read_csv(HERE / "daily.csv").set_index(["key", "day"])
    all_stats = json.loads((HERE / "results.json").read_text())
    tally = {}
    for name in all_stats:
        buy = name.endswith("买")
        a = name.startswith("A")
        prices = orders[(orders["rank"] <= 30) == a]
        initial = {}
        book = defaultdict(list)
        buckets = defaultdict(list)
        for row in prices.itertuples():
            y, o, h, l, c = [
                D(int(x)) / 100
                for x in (row.prev, row.open, row.high, row.low, row.close)
            ]
            limit = (y * (D("19.7") if buy else D("20.3"))).to_integral_value(
                rounding=ROUND_FLOOR if buy else ROUND_CEILING
            ) / 20
            capital = limit * D("1.0015") if buy else y
            lots = int(D(100000) / (30 if a else 70) / capital)
            if row.day == prices.day.iat[0]:
                initial[row.code] = lots
            leg = "idle"
            result = D(0)
            if 0 < l < h:
                if o < limit if buy else o > limit:
                    leg = "open"
                    entry = o
                elif l < limit if buy else h > limit:
                    leg = "late"
                    entry = limit
                if leg != "idle":
                    result = (c - entry if buy else entry - c) - D(".0015") * (
                        entry + c
                    )
            fixed = lots if buy else initial.get(row.code, 0)
            bp = float(result * 10000 / capital)
            book[row.day].append((leg, bp, float(result * lots), float(result * fixed)))
            buckets[leg].append(bp)
        for day, rows in book.items():
            d = daily.loc[(name, day)]
            assert d.posted == len(rows)
            for leg, key, share in [
                ("open", "early", "atOpen"),
                ("late", "later", "afterOpen"),
            ]:
                vals = [r[1] for r in rows if r[0] == leg]
                assert (
                    d[key] == len(vals) and abs(d[share] - sum(vals) / len(rows)) < 1e-7
                )
            assert abs(d.bp - mean(r[1] for r in rows)) < 1e-7
            assert abs(d.cash - sum(r[2] for r in rows)) < 1e-7
            assert abs(d.fixed - sum(r[3] for r in rows)) < 1e-7
        first = sum(buckets["open"])
        follow = sum(buckets["late"])
        fraction = first / -follow if first > 0 and follow < 0 else None
        losses = np.cumsum(sorted(buckets["late"]))
        worst = int(np.where(losses <= -first)[0][0]) + 1 if fraction else 0
        # Gross incentive does not tell us whether opening orders were truly matched.
        tally[name] = {
            "verified": len(prices),
            "days": len(book),
            "open": len(buckets["open"]),
            "intraday": len(buckets["late"]),
            "idle": len(buckets["idle"]),
            "proRata": fraction,
            "worstCount": worst,
            "tenPct": (first + 0.10 * follow) / len(prices),
            "openRate": 100 * len(buckets["open"]) / len(prices),
            "intraRate": 100 * len(buckets["late"]) / len(prices),
        }
    return tally


if __name__ == "__main__":
    orders = pd.read_parquet(HERE / "orders.parquet")
    check_universe(orders)
    out = replay(orders)
    print(out)
    (HERE / "audit.json").write_text(
        json.dumps(out, indent=2, ensure_ascii=False) + "\n"
    )
