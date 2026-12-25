"""Minute windows, original signals and common buy-and-hold inventory."""

import sys
from collections import defaultdict
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
PREV = HERE.parent / "short-term-selloff-2026-12-25"
sys.path.insert(0, str(PREV))
import data205

md = data205.data204
tr = data205.trade204
daily = md.daily
read = md.read
write = md.write
CODES = md.CODES
CASH = 40_000_000  # fen
SEED = 15_000_000
B = tr.BUDGET
MORNING = HERE / "windows.npz"
SIGNALS = PREV / "signals.json.gz"
ORDERS = PREV / "orders.json.gz"


def capture():
    ds, _, _ = daily()
    signals = read(SIGNALS)
    dates = [
        i + 1
        for i, d in enumerate(ds)
        if d in signals and signals[d]["shock"] and "W" in signals[d]["flags"]
    ]
    assert len(dates) == 401
    saved = {"dates": np.array(dates)}
    for k in CODES:
        start, a = md.source(k, ds)
        saved[k] = a[dates, 5:26]
        saved[k + "_opening"] = a[start : start + 20, 210]
    np.savez_compressed(MORNING, **saved)


def size(budget, price, bp):
    cap = (price * 101 + 99) // 100
    n = max(0, (budget - 5000) * 10000 // (10 * cap * (10000 + bp)))
    return n, cap


def initial(k, ds, px, div, opening, tape, refs):
    first = next(i for i, d in enumerate(ds) if d in px)
    budget = SEED
    fills = {}
    for j, bar in enumerate(opening):
        i = first + j
        if md.data203.issue(bar):
            continue
        n, cap = size(budget, bar[3], 3)
        lots, paid, fee = tr.execute(
            tape[i][10:20], n, True, cap, refs[i], tr.guard(k, ds[i]), 3, False
        )
        if lots:
            budget -= paid + fee
            assert budget >= 0
            fills[i] = [lots, paid, fee]
    return fills


def core(k, ds, px, div, fills):
    # Account values are in 0.001 yuan, allowing for odd shares after a split.
    units = mark = 0
    cash = SEED * 10
    owed = defaultdict(int)
    nav = []
    log = []
    inventory = []
    split = None
    for i, d in enumerate(ds):
        inventory.append(units // 100)
        if d in div:
            ticks, pay = div[d]
            owed[pay] += ((units * ticks + 5) // 10) * 10
        cash += owed.pop(d, 0)
        if i in fills:
            n, paid, fee = fills[i]
            units += 100 * n
            cash -= (paid + fee) * 10
        if d in px:
            mark = px[d][1]
        assert cash >= 0
        nav.append(cash + sum(owed.values()) + units * mark)
        log.append([units, cash, sum(owed.values()), units * mark])
        if k == "510500" and d == tr.SPLIT:
            before = units
            units = (units * 114539 + 99999) // 100000
            split = [before, units]
    return {
        "fills": fills,
        "nav": nav,
        "daily": log,
        "inventory": inventory,
        "split": split,
    }


def build():
    ds, px, cash = daily()
    result = {}
    with np.load(MORNING) as early, np.load(md.TAPE) as tapes:
        for k in CODES:
            refs = tr.limits(k, ds, px[k], cash[k])
            fills = initial(
                k,
                ds,
                px[k],
                cash[k],
                early[k + "_opening"].tolist(),
                tapes[k].tolist(),
                refs,
            )
            result[k] = core(k, ds, px[k], cash[k], fills)
            print(
                k,
                len(fills),
                sum(x[1] + x[2] for x in fills.values()) / 100,
                result[k]["split"],
                result[k]["nav"][-1] / 1000,
            )
    write(HERE / "core.json.gz", result)


if __name__ == "__main__":
    if "--capture" in sys.argv:
        capture()
    build()
