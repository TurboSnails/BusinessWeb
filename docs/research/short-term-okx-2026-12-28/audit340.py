"""Recompute fees, positions, settlement timestamps and account P&L without L-300."""

import csv
import gzip
import json
import math
from collections import defaultdict
from datetime import datetime, timedelta

import numpy as np
import pandas as pd
from study340 import COINS, HERE, blocks


def rows(name):
    with gzip.open(HERE / (name + ".csv.gz"), "rt") as f:
        yield from csv.DictReader(f)


def windows():
    bars = defaultdict(list)
    for r in rows("minutes"):
        t = datetime.fromisoformat(r["time"])
        bars[r["coin"], r["kind"], t.replace(minute=t.minute // 5 * 5)].append(r)
    px = {}
    for k, g in bars.items():
        assert len({r["time"] for r in g}) == 5
        qty = sum(float(r["qty"]) for r in g)
        if qty <= 0:
            continue
        if all(r["vol_quote"] for r in g):
            amount = sum(float(r["vol_quote"]) for r in g)
        else:
            amount = sum(
                float(r["qty"])
                * sum(float(r[j]) for j in ("open", "close", "low", "high"))
                / 4
                for r in g
            )
        px[k] = amount / qty
    return px


def check():
    px = windows()
    marks = {}
    fees = defaultdict(list)
    for r in rows("marks"):
        t = datetime.fromisoformat(r["time"])
        c = r["coin"]
        marks[c, t] = float(r["open"])
        if r["rate"]:
            stamp = t + timedelta(seconds=int(float(r["lag"])))
            fees[c, stamp.date()].append((stamp, float(r["rate"])))
    books = {(r["coin"], r["mode"], r["day"]): r for r in rows("orders")}
    status = defaultdict(lambda: [10000, None, 0])
    seen = defaultdict(int)
    for row in rows("events"):
        c = row["coin"]
        hour = int(row["hour"])
        t = datetime.fromisoformat(row["day"]).replace(hour=hour)
        end = t + timedelta(days=10)
        s, p, s1, p1 = [px[c, k, y] for y in (t, end) for k in ("spot", "perp")]
        current = fees[c, t.date()]
        assert len(current) == 3 and max(u for u, _ in current) < t
        active = round(sum(v for _, v in current) * 1e8) > 36000
        assert active == (row["active"] == "True")
        settle = [
            (u, v)
            for i in range(11)
            for u, v in fees[c, (t + timedelta(days=i)).date()]
            if t < u <= end
        ]
        assert len(settle) == 30
        fund = sum(marks[c, u.replace(minute=0, second=0)] * v for u, v in settle)
        mark = marks[c, t.replace(hour=16)]
        cost = (11.5 * (s + s1) + 6.5 * (p + p1)) / 10000
        gross = s1 - s + p - p1 + fund
        assert abs(float(row["net"]) - (gross - cost) * 0.35 / mark) < 1e-12
        seen[c] += 1
        for mode in ["normal", "double", "whole"] if hour == 17 else ["delay"]:
            nav, last, n = status[c, mode]
            b = books.get((c, mode, row["day"]))
            if not active or (last and t <= last):
                assert b is None
                continue
            scale = 1000 if mode != "whole" else (100 if c == "BTC" else 10)
            qty = math.floor(nav * 0.35 * scale / mark) / scale
            nav += qty * (gross - cost * (1 + (mode == "double")))
            assert b and float(b["qty"]) == qty and abs(float(b["nav"]) - nav) < 1e-7
            status[c, mode] = [nav, end, n + 1]
    for (coin, mode), (_, _, n) in status.items():
        assert n == sum(c == coin and m == mode for c, m, _ in books)
    return dict(seen)


def attribution(c, idx):
    def read(name):
        x = pd.read_csv(
            HERE / (name + ".csv.gz"), parse_dates=["day"], float_precision="round_trip"
        )
        return x.loc[x.coin == c].set_index("day")

    e = read("events")
    o = read("orders")
    common = read("common")
    g = e[(e.hour == 17) & e.active].copy()
    book = o[o["mode"] == "normal"]
    g["pnl"] = book.pnl
    g["held"] = g.index.isin(book.index)
    g["sources"] = common[["OKX", "Binance", "Bybit"]].sum(axis=1)
    assert g.sources.notna().all()

    def group(x):
        return {
            "signals": len(x),
            "mean": x.net.mean(),
            "orders": int(x.held.sum()),
            "net": x.pnl.sum(),
        }

    seq = g.index.to_series().diff().dt.days.gt(10).cumsum()
    episodes = [
        {
            "first": str(v.index.min().date()),
            "last": str(v.index.max().date()),
            **group(v),
        }
        for _, v in g.groupby(seq)
    ]
    months = g.index.to_period("M")
    all_months = pd.period_range("2022-03", "2026-11", freq="M")
    m = g.net.groupby(months).agg(["sum", "count"]).reindex(all_months, fill_value=0)
    total = m["sum"].to_numpy()[idx].sum(axis=1)
    n = m["count"].to_numpy()[idx].sum(axis=1)
    draws = total[n > 0] / n[n > 0]
    return {
        "held": group(g[g.held]),
        "skipped": group(g[~g.held]),
        "counts": {str(j): group(v) for j, v in g.groupby("sources")},
        "annual": {str(y): group(v) for y, v in g.groupby(g.index.year)},
        "withoutBestYear": g.pnl.sum() - g.pnl.groupby(g.index.year).sum().max(),
        "episodes": episodes,
        "interval": np.quantile(draws, [0.025, 0.975]).tolist(),
        "nonpositive": (draws <= 0).mean(),
        "valid": len(draws),
    }


if __name__ == "__main__":
    n = check()
    idx = blocks() - 24
    out = {c: {"verified": n[c], **attribution(c, idx)} for c in COINS}
    (HERE / "audit.json").write_text(json.dumps(out, indent=2, allow_nan=False) + "\n")
    for c, v in out.items():
        w = v.pop("episodes")
        print(c, len(w), max(w, key=lambda z: z["signals"]), v)
