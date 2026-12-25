"""Replay the archived bond orders and partition each cash flow at daily marks."""

import sys
from collections import defaultdict
from datetime import date
from math import floor
from pathlib import Path
from statistics import mean

import numpy as np

HERE = Path(__file__).resolve().parent
AUDIT = HERE.parent / "short-term-newcb-audit-2026-12-25"
sys.path.insert(0, str(AUDIT))
from account196 import calendars, run
from market196 import OLD, STAGES, read, write

FEE = 0.0015
CHANGE = "2022-08-01"


def tick(p):
    assert abs(p * 1000 - round(p * 1000)) < 1e-6
    return round(p * 1000)


def limit(ref, up):
    return (tick(ref) * (12 if up else 8) + 5) // 10


def attempt(data, ds, j, late):
    # Start from the original admission test, even on a delayed order.
    first, second, third, fourth = ds[j : j + 4]
    maxpay = tick(data[first][1]) * 105 // 100
    if second not in data or tick(data[second][1]) > maxpay:
        return "prior", None
    if second >= CHANGE and tick(data[second][1]) >= limit(data[first][1], True):
        return "prior", None
    for day, ref in [(third, second), (fourth, third)][: 1 + late]:
        if day not in data:
            return "missing", None
        price = tick(data[day][0])
        cap = maxpay
        if day >= CHANGE:
            ceiling = limit(data[ref][1], True)
            if price >= ceiling:
                return "ceiling", None
            cap = min(cap, ceiling)
        if price > cap:
            return "over", None
    return "filled", cap / 1000


def position(data, ds, j, fee=FEE, late=False):
    status, cap = attempt(data, ds, j, late)
    start = j + 2 + late
    trade = {"status": status, "entry": ds[start]}
    if not cap:
        return trade
    price = data[ds[start]][0]
    cost = price * (1 + fee)
    last = price
    marks = []
    parts = []
    gaps = 0
    for i in range(start, j + 23):
        day = ds[i]
        op, cl = data.get(day, (last, last))
        can_exit = day in data and (day < CHANGE or tick(op) > limit(last, False))
        if not late and start < i <= j + 12:
            parts[-1][1] = (op - last) / cost
        if i >= j + 12 and (can_exit or i == j + 22):
            sold = op if can_exit else last
            break
        if day not in data:
            gaps += 1
        if not late and i < j + 12:
            parts.append([(cl - op) / cost, 0.0])
        marks.append(cl)
        last = cl
    if not can_exit:
        assert fee == 0  # valuation only for old peers
    net = sold * (1 - fee) / cost - 1
    trade.update(
        cap=cap,
        buy=price,
        sell=sold,
        marks=marks,
        end=day,
        gross=sold / price - 1,
        net=net,
        marked=not can_exit,
        gaps=gaps,
    )
    if not late:
        extra = (sold - data.get(ds[j + 12], (marks[9],))[0]) / cost
        fees = -fee * (price + sold) / cost
        assert (
            len(parts) == 10 and abs(sum(map(sum, parts)) + extra + fees - net) < 1e-12
        )
        trade.update(parts=parts, extra=extra, fees=fees)
    return trade


def make_series(pos):
    fields = ["d" + str(i) + suffix for i in range(1, 11) for suffix in ("i", "o")]
    if "buy" not in pos:
        return dict.fromkeys([*fields, "extra", "fees", "net"], 0.0)
    return dict(zip(fields, [n for a in pos["parts"] for n in a], strict=True)) | {
        k: pos[k] for k in ("extra", "fees", "net")
    }


def peers(r, q, ds, j):
    controls = []
    for code, gross in r["controls"].items():
        pos = position(q[code], ds, j, 0.0)
        paid = pos.get("gross", 0.0) if not pos.get("marked") else -1.0
        assert abs(gross - paid) < 1e-12
        lag = (
            position(q[code], ds, j, 0.0, True) if "buy" in pos else {"status": "prior"}
        )
        controls.append({"code": code, "base": pos, "delay": lag})
    assert len(controls) == 5
    assert sum("buy" in c["base"] for c in controls) == r["matched_fill"]
    assert (
        abs(mean(c["base"].get("net", 0.0) for c in controls) - r["matched_mark"])
        < 1e-12
    )
    return controls


def account(ds, signals, bps):
    fee = bps / 10000
    orders = []
    skipped = []
    requests = defaultdict(list)
    sales = defaultdict(float)
    market = defaultdict(float)
    path = []
    cash = 1e6
    for r in signals:
        requests[r["entry"]].append(r)
    for j, day in enumerate(ds):
        spend = 0.0
        slots = floor(cash / 1e5)
        queue = sorted(requests[day], key=lambda x: (-x["size"], x["code"]))
        skipped.extend(r["code"] for r in queue[slots:])
        for r in queue[:slots]:
            if "buy" not in r:
                continue
            qty = 10 * floor(10000 / (r["cap"] * (1 + fee)))
            cost = qty * r["buy"] * (1 + fee)
            assert 0 < cost <= 100000 and len(r["marks"]) >= 9
            assert ds[j + len(r["marks"])] == r["end"]
            spend += cost
            sale = qty * r["sell"] * (1 - fee)
            sales[r["end"]] += sale
            for t, price in enumerate(r["marks"]):
                market[ds[j + t]] += qty * price
            days = (date.fromisoformat(r["end"]) - date.fromisoformat(day)).days
            orders.append(
                {
                    "code": r["code"],
                    "qty": qty,
                    "cost": cost,
                    "pnl": sale - cost,
                    "carry": cost * days * 0.02 / 365,
                    "entry": day,
                    "end": r["end"],
                }
            )
        assert cash >= spend
        cash += sales[day] - spend
        path.append([day, cash, market[day], cash + market[day]])
    assert path[-1][2] == 0 and abs(cash - 1e6 - sum(r["pnl"] for r in orders)) < 1e-5
    years = (date.fromisoformat(ds[-1]) - date.fromisoformat(ds[0])).days / 365.25
    mv, nav = np.array([r[2:] for r in path]).T
    summary = {
        "trades": len(orders),
        "profit": cash - 1e6,
        "after_interest": cash - 1e6 - sum(r["carry"] for r in orders),
        "cagr": (cash / 1e6) ** (1 / years) - 1,
        "drawdown": float((nav / np.maximum.accumulate(nav) - 1).min()),
        "mean_weight": float(np.mean(mv / nav)),
    }
    return {"orders": orders, "path": path, "summary": summary, "skipped": skipped}


def replay():
    base = read(AUDIT / "book.json.gz")["all"]["15"]
    original = {r["code"]: r for r in base["orders"]}
    inputs = read(AUDIT / "trades.json.gz")
    now = []
    later = []
    detail = {}
    for stage, (pre, _, _) in STAGES.items():
        ds = read(OLD / (pre + "calendar.json"))
        quotes = read(OLD / (pre + "quotes.json.gz"))
        q = {
            k: {day: (o, c) for day, o, c, v in vals if min(o, c, v) > 0}
            for k, vals in quotes.items()
        }
        for r in inputs:
            if r["stage"] != stage:
                continue
            code = r["code"]
            j = ds.index(r["date"])
            meta = {k: r[k] for k in ["code", "date", "size", "stage", "venue"]}
            pos = position(q[code], ds, j)
            assert pos["entry"] == r["entry"] and ("buy" in pos) == ("buy" in r)
            if "buy" in pos:
                assert all(
                    pos[k] == r[k] for k in ["cap", "buy", "sell", "end", "marks"]
                )
            lag = position(q[code], ds, j, FEE, True)
            now.append(meta | pos)
            later.append(meta | lag)
            if code in original:
                order = original[code]
                assert abs(order["cost"] * pos["net"] - order["pnl"]) < 1e-7
                matched = peers(r, q, ds, j)
                detail[code] = {
                    "order": order,
                    "base": pos,
                    "delay": lag,
                    "peers": matched,
                    "stage": stage,
                }
    days = calendars()["all"]
    assert len(now) == len(later) == 935 and len(detail) == 776
    assert run(days, now, 15) == base
    assert account(days, now, 15)["path"] == base["path"]
    delayed = {str(f): account(days, later, f) for f in (15, 30)}
    write(HERE / "flows.json.gz", detail)
    write(HERE / "delayed.json.gz", {"signals": later, "accounts": delayed})
    print("Reconciled", len(now), len(detail))
    for f, book in delayed.items():
        print(f, book["summary"])


if __name__ == "__main__":
    replay()
