"""Lagged discount screens, followed by separate conversion and liquidation ledgers."""

import math
from bisect import bisect_left
from collections import Counter, defaultdict
from datetime import date, timedelta

import numpy as np
import pandas as pd

from fetch227 import HERE, J

# isort: split
from events209 import DS, IX, eligible, m, market, read, write

TERMS = J.parent / "short-term-cb-convert-2026-12-25/terms.json"
STOCK = HERE.parents[2] / "research-py/factor-data/cn/prices.parquet"
DAYS = [d for d in DS if "2018-02-01" <= d <= "2023-09-28"]
NAVD = [d for d in DS if DAYS[0] <= d < "2023-11-01"]


def suspensions():
    out = defaultdict(set)
    ids = set()
    for part in read(HERE / "suspensions.json.gz"):
        for a in part["rows"]:
            ids.add(a["id"])
            out[a["stock"]].add(max(a["stamp"][:10], a["path"].split("/")[1]))
    return {k: sorted(v) for k, v in out.items()}, len(ids)


def flagged(d, dates):
    j = bisect_left(dates, d)
    return bool(j and dates[j - 1] >= str(date.fromisoformat(d) - timedelta(days=30)))


def load():
    info, q, em, _ = market()
    terms = read(TERMS)["rows"]
    dates = {
        k: t
        for k, x in info.items()
        for issue, t in [terms.get(k, ("", ""))]
        if issue == x["issue"] and t and t < DAYS[-1]
    }
    codes = sorted({info[k]["stock"] for k in dates})
    f = pd.read_parquet(
        STOCK,
        filters=[
            ("date", ">=", pd.Timestamp("2018-01-01")),
            ("date", "<", pd.Timestamp("2023-11-01")),
            ("code", "in", codes),
        ],
        columns=[
            "code",
            "date",
            "open",
            "close",
            "is_suspended",
            "volume",
            "is_st",
            "ref_close",
            "limit_ratio",
            "limit_up",
            "adj_factor",
        ],
    )
    assert f.date.max() < pd.Timestamp("2023-11-01")
    f = f[(~f.is_suspended) & (f.volume > 0) & (f.open > 0) & (f.close > 0)].copy()
    f["day"] = f.date.dt.strftime("%Y-%m-%d")
    assert not f.duplicated(["code", "day"]).any()
    stk = defaultdict(dict)
    for row in f.itertuples():
        stk[row.code][row.day] = row
    snap = read(m.SNAP)
    cp = {}
    for k in dates:
        s = snap["cb_daily_cols"].get(k)
        if not s:
            continue
        cp[k] = {
            snap["dates"][i]: p
            for i, p in zip(np.cumsum(s["d"]), m.unpack(s["p"]), strict=True)
            if p and p > 0 and snap["dates"][i] < "2023-11-01"
        }
    return dates, info, q, em, stk, cp


def discount(bond, stock, cp):
    # cp in fen, stock in yuan, cb quote in yuan per 100 face.
    return m.mill(bond) * cp <= round(stock * 100) * 99000


def select(dates, info, q, em, stk, cp, prefix=""):
    pauses, unique = suspensions()
    rows = []
    audit = []
    for day in DAYS:
        i = IX[day]
        d = DS[i - 1]
        counts = Counter()
        for k, t in sorted(dates.items()):
            if t > d or not eligible(k, i, info, q, em):
                continue
            venue = "sh" if k.startswith("11") else "sz"
            counts["eligible"] += 1
            counts[venue + "_eligible"] += 1
            stock = info[k]["stock"]
            a = stk[stock].get(d)
            p = cp.get(k, {}).get(d)
            if not a or a.is_st or not p:
                counts["missing_st"] += 1
                counts[
                    venue + ("_no_stock" if not a else "_st" if a.is_st else "_no_cp")
                ] += 1
                continue
            v = a.close * 10000 / p
            if abs(v / em[k][d][1] - 1) > 0.005:
                counts["parity_mismatch"] += 1
                continue
            counts["checked"] += 1
            price = q[k][d][1]
            if not discount(price, a.close, p):
                continue
            counts["discount"] += 1
            if flagged(day, pauses.get(stock, [])):
                counts["pause"] += 1
                continue
            key = "U" if a.limit_up else "O"
            counts[key] += 1
            cap = m.mill(price) * 105 // 100
            if day >= m.CHANGE:
                cap = min(cap, m.bound(price, True))
            rows.append(
                {
                    "rule": key,
                    "entry": day,
                    "code": k,
                    "stock": stock,
                    "size": info[k]["size"],
                    "since": t,
                    "prev": d,
                    "prev_cb": price,
                    "prev_stock": a.close,
                    "cp": p,
                    "prev_discount": 1 - price / v,
                    "cap": cap / 1000,
                }
            )
        audit.append({"day": day, **counts})
    df = pd.DataFrame(audit).fillna(0)
    df.to_csv(HERE / (prefix + "selection.csv"), index=False)
    pd.DataFrame(rows).to_csv(HERE / (prefix + "signals.csv"), index=False)
    print(len(rows), unique, df.drop(columns="day").sum())
    return rows


def floor_hit(x):
    if not (x.ref_close > 0 and 0 < x.limit_ratio < 1):
        return False
    down = (round(x.ref_close * 100) * (100 - round(x.limit_ratio * 100)) + 50) // 100
    return round(x.open * 100) <= down


def exit_path(book, i, stock, lag=0):
    last = None
    marks = []
    for j in range(i, i + 12 + lag):
        day = DS[j]
        assert day < "2023-11-01"
        x = book.get(day)
        if x:
            if j >= i + 1 + lag:
                blocked = (
                    floor_hit(x)
                    if stock
                    else (day >= m.CHANGE and m.mill(x[0]) <= m.bound(last, False))
                )
                if not blocked:
                    return day, x.open if stock else x[0], marks
            last = x.close if stock else x[1]
        assert last is not None
        marks.append(last)
    return day, 0.0, marks[:-1]


def amount(cap, fee):
    return 10 * math.floor(10000 / (cap * (1 + fee)))


def result(quote, cap, price, stock, cp, scale=1):
    qty = amount(cap, 0.0015 * scale)
    units = qty * 10000 // cp if stock else qty
    paid = qty * quote * (1 + 0.0015 * scale)
    receipt = units * price * (1 - (0.0025 if stock else 0.0015) * scale)
    return qty, units, paid, receipt, receipt / paid - 1


def process(r, q, stk, cp):
    k, d, p = r["code"], r["entry"], r["cp"]
    i = IX[d]
    b = q[k]
    s = stk[r["stock"]]
    z = b.get(d)
    first = s.get(d)
    x = {
        **r,
        "converted": False,
        "filled": False,
        "net": 0.0,
        "bond": 0.0,
        "fail": 0.0,
        "double": 0.0,
        "late": 0.0,
        "bad": False,
        "adjust": False,
        "blocked": False,
        "status": "missing",
    }
    prior = s[r["prev"]]
    # Impossible benchmark, no requirement for an actual opening fill.
    if first:
        x["oracle"] = result(r["prev_cb"], r["prev_cb"], first.open, True, p)[-1]
        x["prior_gap"] = first.open / prior.close - 1
    if not z:
        return x
    buy = z[0]
    if first:
        x.update(
            open_discount=1 - buy * p / (10000 * first.open),
            close_discount=1 - z[1] * p / (10000 * first.close),
        )
    if buy > r["cap"] or (d >= m.CHANGE and m.mill(buy) >= m.bound(r["prev_cb"], True)):
        x["status"] = "limit"
        return x
    end, price, marks = exit_path(b, i, False)
    converted = bool(first and cp[k].get(d) == p)
    x.update(
        filled=True,
        buy=buy,
        bond=price / buy - 1,
        fail=result(buy, r["cap"], price, False, p)[-1],
        bond_end=end,
        bond_sell=price,
        converted=converted,
    )
    if converted:
        end, price, marks = exit_path(s, i, True)
        later, lsell, _ = exit_path(s, i, True, 1)
        x.update(
            late_end=later,
            late_sell=lsell,
            late=result(buy, r["cap"], lsell, True, p)[-1],
            day_stock=first.close / first.open - 1,
            overnight=price / first.close - 1,
            stock_open=first.open,
            stock_close=first.close,
            adjust=any(
                abs(s[a].adj_factor / first.adj_factor - 1) > 1e-6
                for a in DS[i + 1 : IX[later] + 1]
                if a in s
            ),
        )
    else:
        x["late"] = x["fail"]
    qty, units, paid, receipt, net = result(buy, r["cap"], price, converted, p)
    x.update(
        status="converted" if converted else ("no_stock" if not first else "terms"),
        qty=qty,
        units=units,
        paid=paid,
        receipt=receipt,
        sell=price,
        end=end,
        marks=marks,
        net=net,
        double=result(buy, r["cap"], price, converted, p, 2)[-1],
        bad=min(price, x["bond_sell"], x.get("late_sell", price)) == 0,
        blocked=IX[end] > i + 1,
    )
    assert len(marks) == IX[end] - i and paid <= 100000
    return x


def main():
    data = load()
    rows = select(*data)
    _, _, q, _, stk, cp = data
    events = [process(r, q, stk, cp) for r in rows]
    write(HERE / "orders.json.gz", events)
    f = pd.DataFrame(events)
    f.drop(columns="marks", errors="ignore").to_csv(HERE / "events.csv", index=False)
    print(pd.crosstab(f.rule, f.status))


if __name__ == "__main__":
    main()
