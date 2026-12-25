"""Separate the calendar and lagged eligibility from the execution tape."""

from collections import Counter
from functools import lru_cache
from statistics import mean

import pandas as pd

from news212 import HERE

# isort: split
from events209 import DS, IX, eligible, m, market, rank_pairs, read, write
from trade209 import FEE, book, trade

RULES = [a + b for a in ["pre", "post"] for b in ["All", "Discount", "High"]]
MODES = ["primary", "opening", "late"]


def calendar(info):
    t = read(HERE / "terms.json")["rows"]
    return {
        k: d
        for k, z in info.items()
        for issue, d in [t.get(k, ("", ""))]
        if issue == z["issue"] and d
    }


def peers(i, k, dates, features):
    d = IX[dates[k]]
    pool = {
        u: x
        for u, x in features.items()
        if u == k or (u in dates and (dates[u] < DS[d - 10] or dates[u] > DS[d + 10]))
    }
    return rank_pairs(k, pool)


def selection(info, q, em):
    dates = calendar(info)
    rows = []

    @lru_cache(maxsize=12)
    def features(i):
        d = DS[i - 1]
        return {
            u: [
                q[u][d][1],
                em[u][d][1],
                x["size"],
                q[u][d][1] / q[u][DS[i - 21]][1] - 1,
            ]
            for u, x in info.items()
            if eligible(u, i, info, q, em)
        }

    for k, D in sorted(dates.items(), key=lambda x: (x[1], x[0])):
        if D not in IX or not "2018-02" <= D < "2026-11":
            continue
        for tag, shift in [("pre", -5), ("post", 0)]:
            i = IX[D] + shift
            prev = DS[i - 1]
            row = {
                "code": k,
                "D": D,
                "stage": tag,
                "signal": prev,
                "entry": DS[i],
                "reason": "ineligible",
            }
            rows.append(row)
            pool = features(i)
            if k not in pool:
                continue
            matches = peers(i, k, dates, pool)
            if not matches:
                row["reason"] = "few"
                continue
            a, b = matches
            assert len(a) == len(b) == 5
            price, parity, size, _ = pool[k]
            emprice = em[k][prev][0]
            row.update(
                reason="ok",
                price=price,
                emprice=emprice,
                parity=parity,
                premium=emprice / parity - 1,
                size=size,
                A=" ".join(a),
                B=" ".join(b),
            )
    return pd.DataFrame(rows)


def groups(stage, price, parity):
    yield stage + "All"
    if price + 1e-9 < parity:
        yield stage + "Discount"
    if parity >= 130:
        yield stage + "High"


def mechanism(k, t, q, em):
    if t["status"] != "exit":
        return {}
    d, e = t["entry"], t["end"]
    if not all(m.good(q, em, k, v) for v in [d, e]):
        return {}
    a, b = em[k][d][1], em[k][e][1]
    return {
        "parity_entry": a,
        "parity_end": b,
        "conversion": b / a - 1,
        "residual": t["gross"] - (b / a - 1),
        "prem_buy": em[k][d][0] / a - 1,
        "prem_exit": em[k][e][0] / b - 1,
    }


def build(selection, q, em):
    orders = []
    events = []

    @lru_cache(maxsize=150)
    def closes(k):
        return {d: (c, c, v) for d, (_, c, v) in q[k].items()}

    for r in selection[selection.reason.eq("ok")].itertuples():
        k = r.code
        a, b = r.A.split(), r.B.split()
        names = sorted({k, *a, *b})
        i = IX[r.entry]
        tapes = {
            mode: {
                u: trade(
                    q[u] if mode == "opening" else closes(u), i, 5, int(mode == "late")
                )
                for u in names
            }
            for mode in MODES
        }
        t = tapes["primary"][k]
        record = dict(id=r.stage + k, code=k, size=r.size, A=a, B=b, **tapes)
        orders.append(record)
        item = dict(
            id=record["id"],
            stage=r.stage,
            code=k,
            entry=r.entry,
            D=r.D,
            signal=r.signal,
            price=r.price,
            parity=r.parity,
            premium=r.premium,
            status=t["status"],
            end=t.get("end"),
            buy=t.get("buy"),
            sell=t.get("sell"),
            cap=t["cap"],
            gross=t["gross"],
            net=t["net"],
            double=t["double"],
            last=t["last"],
            late=tapes["late"][k]["net"],
            opening=tapes["opening"][k]["net"],
            **mechanism(k, t, q, em),
        )
        for f, g in [("A", a), ("B", b)]:
            for name in ["gross", "net", "last"]:
                item[f + "_" + name] = mean(tapes["primary"][u][name] for u in g)
            for name in ["late", "opening"]:
                item[f + "_" + name] = mean(tapes[name][u]["gross"] for u in g)
        for rule in groups(r.stage, r.emprice, r.parity):
            events.append(dict(rule=rule, **item))
    return pd.DataFrame(events), orders


def main():
    info, q, em, _ = market()
    x = selection(info, q, em)
    print(x.groupby(["stage", "reason"]).size(), flush=True)
    x.to_csv(HERE / "selection.csv", index=False)
    z, orders = build(x, q, em)
    print(Counter(z.rule), flush=True)
    write(HERE / "orders.json.gz", orders)
    z.to_csv(HERE / "events.csv", index=False)
    accounts = {}
    for rule in RULES:
        ids = set(z[z.rule == rule].id)
        batch = [rec for rec in orders if rec["id"] in ids]
        accounts[rule] = {mode: book(batch, mode) for mode in MODES}
        accounts[rule]["double"] = book(batch, "primary", 2 * FEE)
    write(HERE / "accounts.json.gz", accounts)


if __name__ == "__main__":
    main()
