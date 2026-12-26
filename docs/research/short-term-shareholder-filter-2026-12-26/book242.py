"""L-192 account with one veto at the original slot, after fixing cash budgets."""

from collections import Counter

import numpy as np
import pandas as pd

from orders242 import lib

# isort: split
from account import fee, lots

assert lib.H == 10


def account(m, z, quote, delay=0, slip=1, veto=False):
    orders = {}
    skips = {(r.t + 1 + delay, r.j) for r in z.itertuples() if veto and r.skip}
    for t, g in z.groupby("t"):
        j = g.j.to_numpy()
        orders[t + 1 + delay] = j[np.lexsort((j, -m.adv[t, j]))[:5]]
    cash = nav = 1e6
    book = {}
    trades = []
    path = []
    cnt = Counter()
    for i in range(m.days.searchsorted("2010-01-04"), m.last + 1):
        day = str(m.days[i].date())
        picks = orders.get(i, [])
        budget = min(0.02 * nav, cash / max(len(picks), 1))
        for j in picks:
            cnt["orders"] += 1
            if (i, j) in skips:
                cnt["skipped"] += 1
                continue
            if j in book or not m.buy[i, j]:
                cnt["unfilled"] += 1
                continue
            op, ref = quote[i, j]
            limit = np.floor(ref * 1.05 * 100) / 100
            if op > limit:
                cnt["above_limit"] += 1
                continue
            qty = lots(budget, limit, m.codes[j])
            if not qty:
                cnt["too_small"] += 1
                continue
            value = qty * op
            paid = value * (1 + slip * m.slip[i, j]) + fee(value, m.rb[i])
            assert 0 < paid <= budget <= cash
            cash -= paid
            book[j] = (i, value / m.o[i, j], paid, day, qty)
            cnt["buys"] += 1
        for j, (entry, units, paid, start, qty) in list(book.items()):
            if i < entry + 10 or m.next_sell[i, j] != i:
                continue
            if i > entry + 10:
                cnt["delayed_sells"] += 1
            value = units * m.o[i, j]
            rec = value * (1 - slip * m.slip[i, j]) - fee(value, m.rs[i])
            cash += rec
            trades.append(
                [
                    str(m.days[entry - 1 - delay].date()),
                    m.codes[j],
                    start,
                    day,
                    qty,
                    paid,
                    rec,
                ]
            )
            del book[j]
        exposure = sum(r[1] * m.close_ff[i, j] for j, r in book.items())
        nav = cash + exposure
        assert cash >= 0 and nav > 0
        path.append([day, cash, exposure, nav])
    v = pd.Series([r[-1] for r in path], index=pd.DatetimeIndex([r[0] for r in path]))
    annual = v.groupby(v.index.year).last()
    years = (v.index[-1] - v.index[0]).days / 365.25
    pnl = np.array([r[-1] - r[-2] for r in trades])
    if not book:
        assert abs(cash - 1e6 - pnl.sum()) < 0.01
    return {
        "counts": dict(cnt),
        "open": len(book),
        "end": nav,
        "cagr": (nav / 1e6) ** (1 / years) - 1,
        "dd": (v / v.cummax() - 1).min(),
        "exposure": np.mean([r[2] / r[3] for r in path]),
        "peak": max(r[2] / r[3] for r in path),
        "win": np.mean(pnl > 0),
        "top10": np.sort(pnl)[-10:].sum(),
        "annual": (annual / annual.shift(fill_value=1e6) - 1).to_dict(),
    }, {"trades": trades, "path": path}
