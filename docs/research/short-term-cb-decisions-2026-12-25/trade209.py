"""Limit order simulation with forced delay and no replacement of failed fills."""

from collections import defaultdict
from datetime import date
from math import floor
from statistics import mean

import pandas as pd

from events209 import DS, HERE, IX, RULES, load, m, market, read, write

FEE = 0.0015


def trade(q, i, h, wait=0):
    prev = q[DS[i - 1]][1]
    cap = m.mill(prev) * 105 // 100
    day = DS[i + wait]
    ref = q.get(DS[i], (None, prev))[1] if wait else prev
    new = day >= m.CHANGE
    if new:
        cap = min(cap, m.bound(ref, True))
    x = {
        "entry": day,
        "cap": cap / 1000,
        "status": "missing",
        "gross": 0.0,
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
        if d in q:
            price, close, _ = q[d]
            if j >= start + h and (d < m.CHANGE or m.mill(price) > m.bound(ref, False)):
                break
            ref = close
        if j == start + h + 10:
            price = 0.0
            break
        marks.append(ref)
    ratio = price / op
    x.update(
        buy=op,
        sell=price,
        marks=marks,
        end=d,
        delay=j - start - h,
        status="exit" if price else "unresolved",
        gross=ratio - 1,
        net=ratio * (1 - FEE) / (1 + FEE) - 1,
        double=ratio * (1 - 2 * FEE) / (1 + 2 * FEE) - 1,
        last=(price or ref) / op - 1,
    )
    return x


def build(z, q):
    records = []
    rows = []
    for rule in RULES:
        for r in z[z.status.eq("ok") & z.kind.eq(rule[0])].itertuples():
            i = IX[r.entry]
            a, b = r.A.split(), r.B.split()
            names = sorted({r.code, *a, *b})
            primary, late = [
                {k: trade(q[k], i, int(rule[1]), w) for k in names} for w in (0, 1)
            ]
            strict = late if r.strict != r.entry else primary
            t = primary[r.code]
            rows.append(
                dict(
                    rule=rule,
                    id=r.id,
                    code=r.code,
                    entry=r.entry,
                    strict_day=r.strict,
                    prev=r.prev,
                    stamp=r.stamp,
                    size=r.size,
                    price=r.price,
                    parity=r.parity,
                    status=t["status"],
                    late_status=late[r.code]["status"],
                    strict_status=strict[r.code]["status"],
                    late=late[r.code]["net"],
                    strict=strict[r.code]["net"],
                    **{
                        k: t[k]
                        for k in ("net", "gross", "double", "last", "gap", "daytime")
                    },
                )
            )
            rec = {
                "rule": rule,
                "id": r.id,
                "code": r.code,
                "size": r.size,
                "A": a,
                "B": b,
                "primary": primary,
                "late": late,
                "strict_later": r.strict != r.entry,
            }
            records.append(rec)
            for label, group in [("A", a), ("B", b)]:
                for f in ["net", "gross", "gap", "daytime", "last"]:
                    values = [primary[c][f] for c in group if primary[c][f] is not None]
                    rows[-1][label + "_" + f] = (
                        mean(values) if len(values) == 5 else None
                    )
                for name, field in [("strict", strict), ("late", late)]:
                    rows[-1][label + "_" + name] = mean(
                        field[c]["gross"] for c in group
                    )
    return records, pd.DataFrame(rows)


def book(records, mode="primary", fee=FEE):
    pending = defaultdict(list)
    for r in records:
        field = (
            ("late" if r["strict_later"] else "primary") if mode == "strict" else mode
        )
        t = r[field][r["code"]]
        pending[t["entry"]].append((r, t))
    cash = peak = 1e6
    dates = [d for d in DS if d >= "2018"]
    pos = {}
    accepted = []
    missed = []
    nav = []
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
                    "pnl": sale - cost,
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
        equity = cash + mark
        nav.append([day, cash, mark, equity])
        peak = max(peak, equity)
        dd = min(dd, equity / peak - 1)
    profit = cash - 1e6
    assert (
        not pos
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
        "weight": mean(r[2] / r[3] for r in nav),
    }
    return {"summary": summary, "orders": accepted, "missed": missed, "daily": nav}


def main():
    assert len(read(HERE / "audit.json")) == 45
    _, q, _, _ = market()
    records, x = build(load(), q)
    write(HERE / "orders.json.gz", records)
    x.to_csv(HERE / "events.csv", index=False)
    accounts = {}
    for rule in RULES:
        group = [r for r in records if r["rule"] == rule]
        accounts[rule] = {v: book(group, v) for v in ["primary", "strict", "late"]}
        accounts[rule]["double"] = book(group, fee=2 * FEE)
        print(rule, accounts[rule]["primary"]["summary"])
    write(HERE / "accounts.json.gz", accounts)


if __name__ == "__main__":
    main()
