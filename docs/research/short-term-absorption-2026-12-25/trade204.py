"""Causal order sizing, budget-based event returns and non-overlapping accounts."""

import math
from collections import defaultdict
from datetime import date

import numpy as np
import pandas as pd

from data204 import CODES, HERE, PANEL, TAPE, daily, data203, write

BUDGET = 10_000_000  # fen
INITIAL = 10 * BUDGET
MODES = ["base", "double", "worst", "late"]
NAMES = [k + flag for k in CODES for flag in "LH"]
SPLIT = "2022-08-26"


def guard(k, d):
    return 195 if k == "588000" or (k == "159915" and d >= "2020-08-24") else 95


def limits(k, ds, px, cash):
    prev = None
    levels = []
    for d in ds:
        if k == "510500" and d == "2022-08-29":
            prev = round(prev / 1.14539)
        levels.append(prev - cash.get(d, (0, None))[0] if prev else None)
        if d in px:
            prev = px[d][1]
    return levels


def execute(block, qty, buy, limit, ref, width, bp, worst):
    if not ref:
        return 0, 0, 0
    remain = qty
    paid = fees = 0
    for j, bar in enumerate(block):
        if not remain:
            break
        request = min(10_000, math.ceil(remain / (10 - j)))
        if data203.issue(bar):
            continue
        _, hi, lo, _, v, z = bar
        if buy and (hi > limit or hi * 1000 >= ref * (1000 + width)):
            continue
        if not buy and lo * 1000 <= ref * (1000 - width):
            continue
        lots = min(request, v // 2000)
        if lots <= 0:
            continue
        price = hi if buy else lo
        if not worst:
            price = min(hi, max(lo, (z * 10 + (v - 1 if buy else 0)) // v))
        amt = price * lots * 10
        fees += max(500, (amt * bp + 5000) // 10000)
        paid += amt
        remain -= lots
    return qty - remain, paid, fees


def event(k, i, p1, ds, bar, refs, div, mode):
    bp = 6 if mode == "double" else 3
    worst = mode == "worst"
    cap = (p1 * 101 + 99) // 100
    target = (BUDGET - 5000) * 10000 // (10 * cap * (10000 + bp))
    start = 20 if mode == "late" else 10
    n, cost, f = execute(
        bar[i][start : start + 10],
        target,
        True,
        cap,
        refs[i],
        guard(k, ds[i]),
        bp,
        worst,
    )
    assert cost + f <= BUDGET
    left = n
    end = i
    proceeds = dividend = 0
    sales = []
    dist = []
    split = False
    for j in range(i + 1, len(ds)):
        if not left:
            break
        end = j
        day = ds[j]
        if day in div:
            ticks, pay = div[day]
            cash = left * 10 * ticks
            dividend += cash
            dist.append((j, pay, cash))
        units, amount, fee = execute(
            bar[j][:10], left, False, None, refs[j], guard(k, day), bp, worst
        )
        if units:
            sales.append((j, units, amount, fee))
        proceeds += amount
        left -= units
        if left and k == "510500" and day == SPLIT:
            split = True
            break
    fees = f + sum(x[3] for x in sales)
    gross = proceeds + dividend - cost
    return {
        "target": target,
        "lots": n,
        "buy": cost,
        "fee": f,
        "sales": sales,
        "dist": dist,
        "failed": left,
        "split": split,
        "end": end,
        "gross": gross / BUDGET,
        "net": (gross - fees) / BUDGET,
        "fees": fees / BUDGET,
        "weight": cost / BUDGET,
        "wait": cost / (n * p1 * 10) - 1 if n else None,
    }


def book(k, orders, ds, px):
    cash = peak = INITIAL
    dd = exposure = interest = 0.0
    blocked = skips = fills = held = 0
    mark = 0
    unpaid = defaultdict(int)
    pending = 0
    payments = {}
    sells = {}
    ledger = []
    used = []
    open_value = 0
    for i, d in enumerate(ds):
        cash += pending
        pending = 0
        if i in payments:
            pay, value = payments.pop(i)
            unpaid[pay] += value
        if i in sells:
            n, amount, fee = sells.pop(i)
            held -= n
            pending = amount - fee
        if i in orders:
            trade = orders[i]
            if held:
                blocked += 1
            elif cash < BUDGET:
                skips += 1
            elif trade["lots"]:
                cash -= trade["buy"] + trade["fee"]
                fills += 1
                used.append(d)
                held = trade["lots"]
                open_value = trade["buy"] / held
                sells = {j: (n, amt, fee) for j, n, amt, fee in trade["sales"]}
                payments = {j: (pay, value) for j, pay, value in trade["dist"]}
                assert not trade["split"]
        cash += unpaid.pop(d, 0)
        assert min(cash, held) >= 0
        if d in px:
            mark = px[d][1]
        value = held * 10 * mark
        if i == len(ds) - 1 and held:
            value = 0
        nav = cash + pending + sum(unpaid.values()) + value
        peak = max(peak, nav)
        dd = min(dd, nav / peak - 1)
        exposure += value / nav
        if i + 1 < len(ds):
            interest += (
                held
                * open_value
                * 0.02
                * (date.fromisoformat(ds[i + 1]) - date.fromisoformat(d)).days
                / 365
            )
        ledger.append([d, cash, pending, sum(unpaid.values()), held, nav])
    assert not sells and not payments
    years = (date.fromisoformat(ds[-1]) - date.fromisoformat(ds[0])).days / 365.25
    return {
        "pnl": (nav - INITIAL) / 100,
        "annual": (nav / INITIAL) ** (1 / years) - 1,
        "drawdown": dd,
        "exposure": exposure / len(ds),
        "blocked": blocked,
        "cash_skips": skips,
        "fills": fills,
        "carry": interest / 100,
        "after": (nav - INITIAL - interest) / 100,
        "held": held,
    }, {"daily": ledger, "entries": used}


def main():
    ds, px, cash = daily()
    lookup = {d: i for i, d in enumerate(ds)}
    raw = pd.read_csv(PANEL, dtype={"asset": str})
    events = []
    accounts = {}
    detail = {}
    with np.load(TAPE) as tapes:
        for k in CODES:
            refs = limits(k, ds, px[k], cash[k])
            bars = tapes[k].tolist()
            active = {"L": {}, "H": {}}
            detail[k] = {}
            for r in raw[
                raw.asset.eq(k) & raw.eligible & raw.date.lt(ds[-5])
            ].itertuples():
                i = lookup[r.date]
                vals = {
                    mode: event(k, i, r.p1, ds, bars, refs, cash[k], mode)
                    for mode in MODES
                }
                t = vals["base"]
                detail[k][i] = t
                if r.signal != "-":
                    active[r.signal][i] = t
                row = {
                    "asset": k,
                    "date": r.date,
                    "signal": r.signal,
                    "change": r.p1 / r.p0 - 1,
                    "multiple": r.amount / r.median,
                    "ratio": (r.d * r.vu) / (r.u * r.vd),
                    "flat": 1 - (r.vu + r.vd) / r.amount,
                    "delayed": int(t["end"] > i + 1),
                    "fill": t["lots"] / t["target"],
                    "wait": t["wait"],
                    "d_ticks": r.d,
                    "u_ticks": r.u,
                    "down_value": r.vd / 100,
                    "up_value": r.vu / 100,
                }
                for mode, trade in vals.items():
                    for f in ("net", "gross", "fees", "weight", "failed", "split"):
                        row[(mode + "_" if mode != "base" else "") + f] = trade[f]
                events.append(row)
            for flag, positions in active.items():
                result, log = book(k, positions, ds, px[k])
                print(
                    k + flag,
                    len(positions),
                    result["fills"],
                    result["blocked"],
                    round(result["pnl"]),
                )
                accounts[k + flag] = {"summary": result, **log}
    frame = pd.DataFrame(events)
    print("failures", frame.filter(regex="split|failed").sum().to_dict())
    frame.to_csv(
        HERE / "events.csv.gz", index=False, compression={"method": "gzip", "mtime": 0}
    )
    write(HERE / "orders.json.gz", {"dates": ds, "detail": detail})
    write(HERE / "accounts.json.gz", accounts)


if __name__ == "__main__":
    main()
