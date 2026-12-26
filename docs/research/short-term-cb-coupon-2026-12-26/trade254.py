"""L-209 execution with ex-interest limits and a separate receivables ledger."""

from collections import defaultdict
from datetime import date
from math import floor
from statistics import mean

from select254 import DS, IX, m

FEE = 0.0015


def trade(q, i, h, wait=0, ex=None, coupon=0.0):
    prev = q[DS[i - 1]][1]
    base = prev - coupon if i == ex else prev
    cap = m.mill(base) * 105 // 100
    day = DS[i + wait]
    ref = q.get(DS[i], (None, base))[1] if wait else base
    if wait and i + wait == ex:
        ref -= coupon
    new = day >= m.CHANGE
    if new:
        cap = min(cap, m.bound(ref, True))
    x = {
        "entry": day,
        "cap": cap / 1000,
        "status": "missing",
        "gross": 0.0,
        "price_only": 0.0,
        "after_tax": 0.0,
        "interest": 0.0,
        "net": 0.0,
        "double": 0.0,
        "last": 0.0,
        "gap": None,
        "daytime": None,
    }
    if day not in q:
        return x
    op, cl, _ = q[day]
    x.update(gap=op / ref - 1, daytime=cl / op - 1)
    if m.mill(op) > cap or (new and m.mill(op) >= m.bound(ref, True)):
        x["status"] = "limit"
        return x
    marks = []
    start = i + wait
    for j in range(start, start + h + 11):
        d = DS[j]
        if j == ex and j > start:
            ref -= coupon
        if d in q:
            price, close, _ = q[d]
            if j >= start + h and (d < m.CHANGE or m.mill(price) > m.bound(ref, False)):
                break
            ref = close
        if j == start + h + 10:
            price = 0.0
            break
        marks.append(ref)
    interest = coupon if ex is not None and start < ex <= j else 0.0

    def net(fee):
        return (price * (1 - fee) + 0.8 * interest) / (op * (1 + fee)) - 1

    x.update(
        buy=op,
        sell=price,
        marks=marks,
        end=d,
        delay=j - start - h,
        status="exit" if price else "unresolved",
        price_only=price / op - 1,
        gross=(price + interest) / op - 1,
        after_tax=(price + 0.8 * interest) / op - 1,
        interest=interest,
        net=net(FEE),
        double=net(2 * FEE),
        last=((price or ref) + interest) / op - 1,
    )
    return x


def book(records, mode="primary", fee=FEE):
    pending = defaultdict(list)
    for r in records:
        t = r[mode][r["code"]]
        pending[t["entry"]].append((r, t))
    cash = peak = 1e6
    dates = [d for d in DS if d >= "2018"]
    pos = {}
    accepted = []
    missed = []
    nav = []
    accrued = defaultdict(float)
    due = defaultdict(float)
    receivable = 0.0
    dd = 0
    for day in dates:
        queue = sorted(
            pending[day], key=lambda pair: (-pair[0]["size"], pair[0]["code"])
        )
        slots = floor(cash / 1e5)
        for r, t in queue:
            k = r["code"]
            if k in pos or slots < 1:
                missed.append([r["id"], "holding" if k in pos else "cash"])
                continue
            slots -= 1
            if "buy" not in t:
                missed.append([r["id"], t["status"]])
                continue
            qty = 10 * floor(10000 / (t["cap"] * (1 + fee)))
            cost = qty * t["buy"] * (1 + fee)
            assert 0 < cost <= 1e5 and cash >= cost
            cash -= cost
            sale = qty * t["sell"] * (1 - fee)
            credit = qty * t["interest"] * 0.8
            if credit:
                accrued[r["ex"]] += credit
                due[DS[IX[r["ex"]] + 5]] += credit
            carry = (
                cost
                * 0.02
                * (date.fromisoformat(t["end"]) - date.fromisoformat(day)).days
                / 365
            )
            accepted.append(
                {
                    "id": r["id"],
                    "code": k,
                    "entry": day,
                    "end": t["end"],
                    "qty": qty,
                    "cost": cost,
                    "pnl": sale + credit - cost,
                    "coupon_net": credit,
                    "carry": carry,
                }
            )
            pos[k] = (t, qty, sale)
        mark = 0.0
        for k, (t, n, sale) in list(pos.items()):
            if t["end"] == day:
                cash += sale
                del pos[k]
            else:
                mark += n * t["marks"][IX[day] - IX[t["entry"]]]
        cash += due[day]
        receivable += accrued[day] - due[day]
        equity = cash + mark + receivable
        nav.append([day, cash, mark, receivable, equity])
        peak = max(peak, equity)
        dd = min(dd, equity / peak - 1)
    profit = cash - 1e6
    assert (
        not pos
        and abs(receivable) < 1e-6
        and abs(sum(v["pnl"] for v in accepted) - profit) < 1e-5
        and len(accepted) + len(missed) == len(records)
    )
    years = (date.fromisoformat(dates[-1]) - date.fromisoformat(dates[0])).days / 365.25
    summary = {
        "n": len(accepted),
        "profit": profit,
        "after": profit - sum(v["carry"] for v in accepted),
        "annual": (cash / 1e6) ** (1 / years) - 1,
        "dd": dd,
        "weight": mean(r[2] / r[-1] for r in nav),
    }
    return {"summary": summary, "orders": accepted, "missed": missed, "daily": nav}
