"""Separate available features from retrospective full-session diagnostics."""

import gzip
import json
import sys

import numpy as np
import pandas as pd

from fetch243 import HERE, OLD, windows

sys.path.insert(0, str(OLD))
from book242 import fee, lots
from orders242 import lib

BOOKS = "GEU"
RULES = [k + v for k in BOOKS for v in "NSR"]
MODES = ["main", "worst", "double", "later"]
CLOCK = [
    t.strftime("%H%M")
    for start in ["09:35", "13:05"]
    for t in pd.date_range("2020-01-02 " + start, periods=24, freq="5min")
]


def archive():
    rows = json.loads(gzip.decompress((HERE / "minutes.json.gz").read_bytes()))
    assert [tuple(x[:3]) for x in rows] == windows()
    return rows


def parse(rows, day):
    marks = {}
    for date, time, *nums in rows:
        if date != day:
            continue
        assert time[:8] == date.replace("-", "") and time[12:] == "00000"
        key = time[8:12]
        if key in marks:
            marks[key] = None
            continue
        try:
            marks[key] = tuple(map(float, nums))
        except ValueError:
            marks[key] = None
    return marks


def valid(bar):
    if not bar:
        return False
    o, h, l, c, v, a = bar
    return (
        np.isfinite(bar).all()
        and min(bar) > 0
        and l <= min(o, c) <= max(o, c) <= h
        and l - 0.0100001 <= a / v <= h + 0.0100001
    )


def summary(bars, d):
    if set(bars) != set(CLOCK) or any(not bars[k] for k in CLOCK):
        return False, np.nan
    data = np.asarray([bars[k] for k in CLOCK])
    v, a = data[:, 4:].sum(0)
    ok = bool(
        np.isfinite(data).all()
        and v > 0
        and a > 0
        and d.volume > 0
        and d.amount > 0
        and abs(data[-1, 3] - d.close) < 0.005
        and abs(v / d.volume - 1) <= 0.05
        and abs(a / d.amount - 1) <= 0.05
    )
    last_v, last_a = data[-6:, 4:].sum(0)
    return ok, last_a / last_v / (a / v) - 1 if ok and last_v > 0 else np.nan


def decide(bar, ref):
    if not valid(bar) or not ref > 0:
        return False, False, False
    o, _h, l, c, v, a = bar
    above = c * v > a + 1e-6
    return True, bool(c > o and above and c > ref), bool(l < ref and c >= ref and above)


def block(bars, key):
    b = bars.get(key)
    if not valid(b):
        return [False, np.nan, np.nan, np.nan, 0]
    _, hi, lo, _, v, a = b
    return [True, max(lo, min(hi, a / v)), hi, lo, int(v // 10000) * 100]


def limit_price(ref):
    # Exact for cent-quoted reference prices, including 8.60 and 137.60.
    return np.floor(ref * 105 + 1e-7) / 100


def prepare(m):
    raw = pd.read_parquet(
        lib.store.market_dir("cn") / "prices.parquet",
        columns=[
            "date",
            "code",
            "open",
            "high",
            "low",
            "close",
            "volume",
            "amount",
            "ref_close",
            "is_st",
        ],
        filters=[("date", ">=", pd.Timestamp("2020-01-01")), ("date", "<", lib.CUT)],
    )
    assert raw.date.max() < pd.Timestamp("2023-11-01")
    z = pd.read_csv(
        OLD / "slots.csv",
        dtype={"code": str},
        usecols=["code", "day", "buy", "slot", "t", "j", "book", "split"],
    )
    z = z[z.day >= "2020-01-01"].reset_index(drop=True)
    assert (
        (m.days[z.t] == pd.to_datetime(z.day)).all()
        and (m.days[z.t + 1] == pd.to_datetime(z.buy)).all()
        and (m.codes[z.j] == z.code).all()
    )
    mask = pd.MultiIndex.from_frame(raw[["date", "code"]])
    days = {}
    for f in ("buy", "day"):
        ix = mask.get_indexer(pd.MultiIndex.from_arrays([pd.to_datetime(z[f]), z.code]))
        for k, d in zip(
            zip(z[f], z.code, strict=True), raw.iloc[ix].itertuples(), strict=True
        ):
            days[k] = d if str(d.date.date()) == k[0] and d.code == k[1] else None
    del raw, mask
    rows = []
    for code, t, b, data in archive():
        assert all(y[0] in [t, b] for y in data)
        first, second = parse(data, t), parse(data, b)
        p, d = days[(t, code)], days[(b, code)]
        assert p is not None
        sig_ok, tail = summary(first, p)
        day_ok, _ = summary(second, d) if d else (False, np.nan)
        ref, op, close = (
            (d.ref_close, d.open, d.close) if d else (np.nan, np.nan, np.nan)
        )
        bar = second.get("0935")
        n, s, r = decide(bar, ref)
        first_ok = bool(n and abs(bar[0] - op) < 0.005)
        cap = limit_price(ref)
        st = bool(d.is_st) if d and pd.notna(d.is_st) else True
        rate = (
            0.20
            if code.startswith(("688", "689"))
            or (b >= "2020-08-24" and code.startswith(("300", "301")))
            else (0.05 if st else 0.10)
        )
        upper = np.floor(ref * (1 + rate) * 100 + 0.500001) / 100
        rec = {
            "code": code,
            "day": t,
            "buy": b,
            "N": n,
            "S": s,
            "R": r,
            "sig_ok": sig_ok,
            "day_ok": day_ok,
            "open_ok": first_ok,
            "tail": tail,
            "ref": ref,
            "op": op,
            "cls": close,
            "c5": bar[3] if n else np.nan,
            "o5": bar[0] if n else np.nan,
            "vwap5": bar[5] / bar[4] if n else np.nan,
            "low5": bar[2] if n else np.nan,
            "limit": cap,
            "cap": min(cap, round(upper - 0.01, 2)),
        }
        for key, prefix in [("0945", "x"), ("0950", "y")]:
            fields = block(second, key)
            for label, value in zip(
                ["ok", "vwap", "high", "low", "room"], fields, strict=True
            ):
                rec[prefix + "_" + label] = value
        rows.append(rec)
    z = z.merge(pd.DataFrame(rows), on=["code", "day", "buy"], validate="m:1")
    z["O"] = m.buy[z.t + 1, z.j] & (z.op <= z.limit)
    z["live"] = (z.op > 0) & (m.o[z.t + 1, z.j] > 0)
    assert len(z) == 1701 and not z.duplicated(["book", "code", "day"]).any()
    assert z.t.max() + 31 <= m.last
    return z


def price(r, rule, budget, mode):
    if not getattr(r, rule):
        return 0, 0.0, "no_signal"
    if rule == "O":
        return lots(budget, r.limit, r.code), r.op, "opening"
    if not r.live:
        return 0, 0.0, "missing"
    if mode == "later":
        ok, avg, high, low, room = r.y_ok, r.y_vwap, r.y_high, r.y_low, r.y_room
    else:
        ok, avg, high, low, room = r.x_ok, r.x_vwap, r.x_high, r.x_low, r.x_room
    if not ok:
        return 0, 0.0, "missing"
    if low > r.cap:
        return 0, 0.0, "above"
    if high > r.cap and mode != "worst":
        return 0, 0.0, "uncertain"
    wanted = lots(budget, r.cap, r.code)
    n = min(wanted, room)
    if n < 100 or (r.code.startswith(("688", "689")) and n < 200):
        return 0, 0.0, "size"
    if high > r.cap:
        return n, r.cap, "adverse"
    return (
        n,
        min(high, r.cap) if mode == "worst" else min(avg, r.cap),
        "partial" if n < wanted else "full",
    )


def entry(m, r, rule, budget, mode):
    n, p, reason = price(r, rule, budget, mode)
    if not n:
        return 0, 0.0, 0.0, reason
    i, j = r.t + 1, r.j
    notional = n * p
    cost = notional * (1 + (2 if mode == "double" else 1) * m.slip[i, j]) + fee(
        notional, m.rb[i]
    )
    assert 0 < cost <= budget
    # adjusted units, conversion factor set at the opening print
    return n, cost, n * r.op / m.o[i, j], reason


def proceeds(m, i, j, units, mode):
    sale = units * m.o[i, j]
    return sale * (1 - (2 if mode == "double" else 1) * m.slip[i, j]) - fee(
        sale, m.rs[i]
    )
