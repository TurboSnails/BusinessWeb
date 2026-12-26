"""End-of-day signals and executable two-session trades."""

import csv
import gzip
import json
from fractions import Fraction
from statistics import median

import numpy as np
from scipy.stats import rankdata

from extract250 import CODES, HERE

BASE = HERE.parent / "short-term-etf-dividend-2026-12-25"
RULES = [p + x for p in CODES for x in ("HU", "HD", "LU", "LD")]


def load(name):
    with gzip.open(BASE / (name + ".json.gz")) as f:
        return json.load(f)


def market(k):
    raw = load("quotes")[CODES[k]]["bars"]
    days = sorted(d for d in raw if d >= "2019-11-01")
    cash = {
        r["ex"]: (r["cash"], r["pay"])
        for r in load("actions")
        if r["code"] == CODES[k] and r["ex"] >= days[0]
    }
    assert all(d in days and d < pay <= days[-1] for d, (_, pay) in cash.items())
    bars = []
    for d in days:
        o, c, h, l, v, _ = raw[d]
        assert v > 0 and 0 < l <= min(o, c) <= max(o, c) <= h
        div, pay = cash.get(d, (0, None))
        bars.append({"d": d, "o": o, "c": c, "div": div, "pay": pay, "blocked": False})
    for b, a in zip(bars[1:], bars):
        ref = round(1000 * (a["c"] - b["div"]))
        up = (ref * 11 + 5) // 10
        down = (ref * 9 + 5) // 10
        op = round(1000 * b["o"])
        cl = round(1000 * b["c"])
        assert down <= op <= up and down < cl <= up, (k, b, a)
        b["blocked"] = op == up
    return bars


def classify(vol, current):
    assert len(vol) == 20
    v = Fraction(current["pv"], current["cv"])
    m = median(vol)
    up = current["po"] * current["old_c"] - current["co"] * current["old_p"]
    if not up or v == m:
        return ""
    return ("H" if v > m else "L") + ("U" if up > 0 else "D")


def panel(k, bars):
    with (HERE / "counts.csv").open() as f:
        opt = {
            r["day"]: {a: int(v) for a, v in r.items() if a not in ("day", "product")}
            for r in csv.DictReader(f)
            if r["product"] == k
        }
    days = [b["d"] for b in bars]
    assert list(opt) == days[days.index(min(opt)) :]
    ret = np.array(
        [0] + [(b["c"] + b["div"]) / a["c"] - 1 for b, a in zip(bars[1:], bars)]
    )
    hist = []
    rows = {}
    for i, d in enumerate(days[:-3]):
        if d not in opt:
            continue
        r = opt[d]
        assert r["cv"] > 0 and r["pv"] > 0
        v = Fraction(r["pv"], r["cv"])
        if len(hist) >= 20 and min(r[x] for x in ("old_c", "old_p", "co", "po")) > 0:
            x = classify(hist[-20:], r)
            if x:
                rows[i] = {
                    "day": d,
                    "group": x,
                    "v": float(v),
                    "base": float(median(hist[-20:])),
                    "p": r["po"] / r["co"],
                    "prev": r["old_p"] / r["old_c"],
                    "ret": ret[i],
                    "week": np.prod(1 + ret[i - 4 : i + 1]) - 1,
                    "vol": np.std(ret[i - 19 : i + 1]),
                }
        hist.append(v)
    return rows


def match(rows):
    idx = np.array(list(rows))
    x = np.array([[r[a] for a in ("ret", "week", "vol")] for r in rows.values()])
    labels = np.array([list(r["group"]) for r in rows.values()])
    for j, i in enumerate(idx):
        same = labels == labels[j]
        gap = abs(idx - i)
        pool = (gap >= 4) & (gap <= 252)
        for a, axis in [("A", 0), ("B", 1)]:
            cand = np.flatnonzero(pool & same[:, axis] & ~same[:, 1 - axis])
            ranks = rankdata(x[np.r_[j, cand]], axis=0)
            dist = abs(ranks[1:] - ranks[0]).sum(axis=1)
            near = np.lexsort((idx[cand], gap[cand], dist))[:5]
            rows[i][a] = idx[cand[near]].tolist()


def trade(bars, i, lag=0, fee=0.0005, tick=0.0):
    a, b = bars[i + lag + 1 : i + lag + 3]
    if a["blocked"]:
        return 0.0
    enter = (a["o"] + tick) * (1 + fee)
    exit_price = (b["c"] - tick) * (1 - fee)
    return (exit_price + b["div"]) / enter - 1


def account(bars, idx, fee=0.0005, lag=0, tick=0.0):
    slots = [{"cash": 50000.0, "recv": {}, "qty": 0} for _ in range(2)]
    opens = {i + lag + 1: i for i in idx}
    path = []
    orders = []
    for i, b in enumerate(bars):
        d = b["d"]
        if i in opens and not b["blocked"]:
            paid = (b["o"] + tick) * (1 + fee)
            for j, s in enumerate(slots):
                if s["qty"]:
                    continue
                qty = int(s["cash"] / (paid * 100)) * 100
                if not qty:
                    continue
                s["cash"] -= qty * paid
                s["qty"] = qty
                s["entry"] = i
                orders.append(
                    {
                        "signal": bars[opens[i]]["d"],
                        "start": d,
                        "end": bars[i + 1]["d"],
                        "slot": j,
                        "qty": qty,
                        "buy": paid,
                        "sell": (bars[i + 1]["c"] - tick) * (1 - fee),
                        "div": bars[i + 1]["div"],
                    }
                )
                break
        for s in slots:
            if s["qty"] and i > s["entry"]:
                assert i == s["entry"] + 1
                if b["div"]:
                    p = b["pay"]
                    s["recv"][p] = s["recv"].get(p, 0) + s["qty"] * b["div"]
                s["cash"] += s["qty"] * (b["c"] - tick) * (1 - fee)
                s["qty"] = 0
            s["cash"] += s["recv"].pop(d, 0)
            assert s["cash"] >= 0
        path.append(
            sum(s["cash"] + s["qty"] * b["c"] + sum(s["recv"].values()) for s in slots)
        )
    assert all(not s["qty"] and not s["recv"] for s in slots)
    assert (
        abs(
            path[-1]
            - 100000
            - sum(r["qty"] * (r["sell"] + r["div"] - r["buy"]) for r in orders)
        )
        < 1e-6
    )
    return {
        "profit": path[-1] - 100000,
        "filled": len(orders),
        "dd": min(np.array(path) / np.maximum.accumulate(path) - 1),
    }, {"orders": orders, "equity": path}
