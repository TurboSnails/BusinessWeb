"""Reprice all eligible orders before simulating shared cash and overnight reservations."""

from collections import Counter, defaultdict
from datetime import date
from math import floor

import numpy as np

from sources251 import (
    DAYS,
    DS,
    ETF,
    HERE,
    IX,
    RECENT,
    dump,
    inputs,
    m,
    market,
    prior,
    variant,
)

BOOKS = ("N", "M", "R", "NM", "NR", "MR", "NMR")


def delayed(t, q, checks):
    # Missing daily prices remain untradable. A missing intraday quote is
    # disclosed and replaced only on the affected side.
    r = {key: t[key] for key in ("uid", "code", "entry", "leg", "cap", "size")}
    r["fallback"] = []
    k, d = t["code"], t["entry"]
    quotes = q[k]

    def price(day):
        c = checks[k][day]
        if c["status"] == "ok":
            return c["price"]
        r["fallback"].append(day)
        return quotes[day][0]

    if d not in quotes:
        return r
    i = IX[d]
    ref = quotes[DS[i - 1]][1]
    op = price(d)
    if m.mill(op) > m.mill(t["cap"]) or m.mill(op) >= m.bound(ref, True):
        return r
    h = 10 if r["leg"] == "N" else 5
    marks = []
    for j in range(i, i + h + 11):
        end = DS[j]
        if end in quotes:
            if j >= i + h:
                sale = price(end)
                if m.mill(sale) > m.bound(ref, False):
                    break
            ref = quotes[end][1]
        if j == i + h + 10:
            sale = 0.0
            break
        marks.append(ref)
    r.update(buy=op, sell=sale, end=end, marks=marks)
    return r


def tapes():
    rows = inputs()
    checks = prior.read(HERE / "checks.json.gz")
    _, q, *_ = market()
    out = {}
    for strict in [False, True]:
        for mode in ("all", "new", "hour"):
            arr = []
            for r in rows:
                if mode != "all" and r["entry"] < RECENT:
                    continue
                t = variant(r, strict)
                if mode == "hour":
                    t = delayed(t, q, checks)
                if "buy" in t:
                    assert t["sell"] > 0 and 0 < t["buy"] <= t["cap"]
                    assert IX[t["end"]] - IX[t["entry"]] == len(t["marks"])
                    if mode != "hour":
                        assert t["buy"] == q[t["code"]][t["entry"]][0]
                        assert t["sell"] == q[t["code"]][t["end"]][0]
                arr.append(t)
            out[mode, strict] = sorted(
                arr,
                key=lambda t: (
                    t["entry"],
                    -t["size"],
                    t["code"],
                    "NMR".index(t["leg"]),
                    t["uid"],
                ),
            )
    return out


def run(arr, days, book, bp, capital=1000000, skip=False, until=None):
    pending = defaultdict(list)
    for t in arr:
        if t["leg"] in book and days[0] <= t["entry"] <= (until or days[-1]):
            pending[t["entry"]].append(t)
    fee = bp / 10000
    orders = []
    cash = capital
    nav = []
    position = {}
    for d in days:
        slots = floor(cash / 100000)
        assigned = set()
        for t in pending[d]:
            k = t["code"]
            r = {key: t[key] for key in ("uid", "leg", "code", "entry", "cap")}
            r["fallback"] = t.get("fallback", [])
            orders.append(r)
            if skip and r["fallback"]:
                r["status"] = "excluded"
            elif k in position or k in assigned:
                r["status"] = "occupied"
            elif not slots:
                r["status"] = "cash"
            else:
                assigned.add(k)
                slots -= 1
                if "buy" not in t:
                    r["status"] = "miss"
                    continue
                qty = 10 * floor(10000 / (t["cap"] * (1 + fee)))
                cost = qty * t["buy"] * (1 + fee)
                sale = qty * t["sell"] * (1 - fee)
                assert qty >= 10 and cost <= 100000 and 0 < cost <= cash and sale > 0
                cash -= cost
                position[k] = (t, qty, sale)
                r.update(
                    status="fill",
                    qty=qty,
                    cost=cost,
                    buy=t["buy"],
                    sell=t["sell"],
                    end=t["end"],
                    pnl=sale - cost,
                    benchmark=cost * (ETF[t["end"]] / ETF[d] - 1),
                )
        mark = 0.0
        for k, (t, n, sale) in list(position.items()):
            if d == t["end"]:
                cash += sale
                del position[k]
            else:
                mark += n * t["marks"][IX[d] - IX[t["entry"]]]
        nav.append([d, cash, mark, cash + mark])
    assert (
        not position
        and abs(cash - capital - sum(r.get("pnl", 0.0) for r in orders)) < 1e-5
    )
    return orders, nav


def group(orders, key):
    result = defaultdict(float)
    for r in orders:
        result[r[key]] += r["pnl"]
    return result


def summary(orders, nav, capital):
    tr = [r for r in orders if r["status"] == "fill"]
    wealth = np.array([capital] + [z[3] for z in nav])
    pnl = wealth[-1] - capital
    days = [r[0] for r in nav]
    years = (date.fromisoformat(days[-1]) - date.fromisoformat(days[0])).days / 365.25
    dd = wealth / np.maximum.accumulate(wealth) - 1
    end = int(np.argmin(dd))
    start = int(np.argmax(wealth[: end + 1]))
    attr = group(tr, "leg")
    yearly = {}
    months = {}
    for d, _, _, v in nav:
        yearly[d[:4]] = v
        months[d[:7]] = v
    yr = list(yearly)
    yearly = {
        y: yearly[y] - (capital if not j else yearly[yr[j - 1]])
        for j, y in enumerate(yr)
    }
    mm = list(months)
    # First and last months are incomplete in both date ranges.
    worst = min(
        (months[mm[i]] / months[mm[i - 12]] - 1, mm[i - 11], mm[i])
        for i in range(12, len(mm) - 1)
    )
    return {
        "n": len(orders),
        "counts": dict(Counter(r["status"] for r in orders)),
        "pnl": pnl,
        "cagr": (wealth[-1] / capital) ** (1 / years) - 1,
        "dd": dd[end],
        "peak": days[max(0, start - 1)],
        "trough": days[max(0, end - 1)],
        "worst": worst,
        "by_year": yearly,
        "by_leg": dict(attr),
        "excess": pnl - sum(r["benchmark"] for r in tr),
        "trim_days": pnl - sum(sorted(group(tr, "entry").values(), reverse=True)[:5]),
        "trim_bonds": pnl - sum(sorted(group(tr, "code").values(), reverse=True)[:10]),
        "affected": sum(bool(r["fallback"]) for r in tr),
        "fallback": sum(r["pnl"] for r in tr if r["fallback"]),
        "invested": np.mean([z[2] / z[3] for z in nav]),
    }


def options():
    for mode in ("all", "new", "hour"):
        for strict in (False, True):
            for bp in (15, 30):
                yield mode, strict, bp, 1000000, False
                if mode == "hour":
                    yield mode, strict, bp, 1000000, True
        if mode != "hour":
            for capital in (200000, 500000):
                yield mode, False, 15, capital, False


def key(mode, strict, bp, cap, skip):
    return "-".join(
        [
            mode,
            "strict" if strict else "normal",
            str(bp),
            str(cap // 10000),
            "clean" if skip else "keep",
        ]
    )


def main():
    data = tapes()
    paths = {}
    results = {}
    for params in options():
        mode, strict, bp, cap, skip = params
        case = key(*params)
        paths[case] = {}
        results[case] = {}
        for book in BOOKS:
            orders, nav = run(
                data[mode, strict],
                DAYS if mode == "all" else DAYS[DAYS.index(RECENT) :],
                book,
                bp,
                cap,
                skip,
            )
            paths[case][book] = {"orders": orders, "nav": nav}
            results[case][book] = summary(orders, nav, cap)
        x = results[case]["NMR"]
        print(
            case,
            round(x["pnl"]),
            round(x["cagr"] * 100, 2),
            round(x["dd"] * 100, 2),
            x["counts"],
            x["affected"],
        )
    dump("results.json", results)
    dump("books.json.gz", paths)


if __name__ == "__main__":
    main()
