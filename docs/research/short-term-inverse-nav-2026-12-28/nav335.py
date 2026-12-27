"""Minute account revaluation, fixed five-minute order fills, no signal changes."""

import csv
import gzip
import json
from decimal import Decimal
from types import SimpleNamespace

import numpy as np
import pandas as pd
from panel335 import HERE, OLD, SCALE, times

# isort: split
import audit333 as prev

FEE = float(prev.FEE)
SPOT = float(prev.SPOT)


def paths():
    with gzip.open(OLD / "tape.csv.gz", "rt") as f:
        tape = {
            (r["coin"], r["kind"], r["day"], int(r["minute"])): tuple(
                Decimal(r[k]) for k in ("volume", "amount", "buyVolume", "buyAmount")
            )
            for r in csv.DictReader(f)
        }
    p = prev.payments()
    original = json.loads((OLD / "audit.json").read_text())
    modes = {"base": {}, "cap": {}}
    for c in prev.FACE:
        with gzip.open(OLD / "orders.csv.gz", "rt") as f:
            rows = [
                r for r in csv.DictReader(f) if r["mode"] == "normal" and r["coin"] == c
            ]
        modes["base"][c] = [prev.trade(tape, p, r, False) for r in rows]
        modes["cap"][c] = original[c]["orders"]
        assert [prev.trade(tape, p, r, True) for r in rows] == modes["cap"][c]
    return modes


def prices(c):
    df = pd.read_parquet(HERE / (c + ".parquet"))
    df.index = pd.to_datetime(df.pop("minute"), unit="m")
    assert df.index.is_unique and df.index.is_monotonic_increasing
    for col in df:
        if not col.endswith("zero"):
            df[col] = df[col].replace(0, np.nan) / SCALE
    return df


def funding():
    out = {}
    p = prev.payments()
    for (c, day), values in p.items():
        if len(values) == 3:
            for i, (rate, mark) in enumerate(values):
                out[c, pd.Timestamp(day) + pd.offsets.Hour(8 * i)] = float(rate / mark)
    return out


def book(c, r, mkt, pay, initial):
    idx = times(SimpleNamespace(**r), r["closeExtra"])
    q = mkt.loc[idx]
    n = len(q)
    # Changes to free USDT, coin balance excluding open face/mark, and short USD face.
    delta = np.zeros((n, 4))
    touched = np.zeros(n, dtype=bool)
    full = sum(a[1] for a in r["records"]["short"]) * prev.FACE[c]
    for kind, legs in r["records"].items():
        for minute, units, amount, _ in legs:
            when = r["day"] if kind in ("spotBuy", "short") else r["exit"]
            i = idx.get_loc(pd.Timestamp(when) + pd.offsets.Minute(minute + 4))
            touched[i] = True
            if kind == "spotBuy":
                delta[i, :2] = [-amount * (1 + SPOT), units]
            elif kind == "spotSell":
                delta[i, :2] = [amount * (1 - SPOT), -units]
            else:
                sign = 1 if kind == "short" else -1
                delta[i, 1:3] = [-(sign + FEE) * amount, sign * units * prev.FACE[c]]
    for t in idx[(idx.hour % 8 == 0) & (idx.minute == 0)]:
        i = idx.get_loc(t)
        delta[i, 1] = delta[i, 3] = pay[c, t] * full
    assert np.count_nonzero((idx.hour % 8 == 0) & (idx.minute == 0)) == 30
    cash, b, face, fees = delta.cumsum(axis=0).T
    cash += initial
    assert min(cash) > 0 and np.all((face >= 0) & (face <= full))
    assert face[-1] == 0 and -1e-10 <= b[-1] < float(prev.STEP[c]) + 1e-10
    assert abs(cash[-1] - initial - r["pnl"]) < 1e-7
    b[-1] = 0
    s, m, f = [q[k + "_c"].to_numpy() for k in ("spot", "mark", "perp")]

    def equity(spot, mark):
        coins = b + np.where(face > 0, face / mark, 0)
        return cash + np.where((face == 0) & (b == 0), 0, coins * spot)

    value = equity(s, m)
    idle = (face == 0) & (b == 0)
    phase = np.where(
        face == full,
        "hedged",
        np.where(np.maximum.accumulate(face) == full, "selling", "buying"),
    )
    phase[idle] = "flat"
    guard = (phase == "hedged") & ~touched
    floor = np.where(guard, equity(q.spot_l.to_numpy(), q.mark_h.to_numpy()), value)
    ceiling = np.where(guard, equity(q.spot_h.to_numpy(), q.mark_l.to_numpy()), value)
    stale = (q.spot_zero.to_numpy() > 0) | ((face > 0) & (q.perp_zero.to_numpy() > 0))
    tradeable = ~stale & np.isfinite(s) & ((face == 0) | np.isfinite(f))
    tick = float(prev.STEP[c])
    available = b + np.where(face > 0, face / f * (1 - FEE), 0)
    exit_value = np.where(
        idle,
        cash,
        np.where(
            tradeable, cash + np.floor(available / tick) * tick * s * (1 - SPOT), np.nan
        ),
    )
    assert np.nanmin(available) >= -1e-9 and value[-1] == exit_value[-1] == cash[-1]
    df = pd.DataFrame(
        {
            "mark": value,
            "sale": exit_value,
            "low": floor,
            "high": ceiling,
            "active": np.where(tradeable | idle, value, np.nan),
            "spot": s,
            "perp": f,
            "reference": m,
            "delta": b * s,
            "balance": b,
            "face": face,
            "funding": fees,
            "cash": cash,
            "stage": pd.Categorical(phase),
            "filled": touched,
            "zero": stale,
        },
        index=idx,
    )
    df["end"] = False
    df.iloc[-1, df.columns.get_loc("end")] = True
    return df
