"""Cash in millionths of a yuan, prices in mills, volume in individual bonds."""

from collections import Counter, defaultdict
from datetime import date
from statistics import mean

from input255 import BOOKS, DS, HERE, IX, PERIODS, m

# isort: split
from replay211 import check, labels
from sources251 import market

UNIT = 1000000
SLOT = 100000 * UNIT
INITIAL = 10 * SLOT
BUY_RATE = 1003
SELL_RATE = 997


def index_bars(scale, quotes):
    result = {}
    expected = labels(scale)
    for k, meta in m.read(HERE / f"bars{scale}.json.gz").items():
        factor = 10 if k.startswith("11") else 1
        for day, rows in meta["days"].items():
            if day not in quotes[k]:
                continue
            qc = check(scale, k, day, rows, quotes[k][day])["status"]
            unique = Counter(r[0] for r in rows)
            bars = []
            for stamp, op, hi, lo, cl, vol in sorted(rows):
                if stamp not in expected or unique[stamp] != 1:
                    continue
                if not (vol > 0 and 0 < lo <= min(op, cl) <= max(op, cl) <= hi):
                    continue
                bars.append(
                    (stamp, *map(m.mill, [op, hi, lo, cl]), int(vol * factor), qc)
                )
            result[k, day] = bars
    return result


def execute(bars, day, ref, remaining, divisor, cap=None, later=False):
    buy = cap is not None
    bound = m.bound(ref, buy)
    parts = []
    for stamp, op, hi, lo, cl, vol, qc in bars:
        if not later and stamp <= "10:30":
            continue
        if buy and stamp > "11:30":
            break
        proxy = (op + hi + lo + cl + (3 if buy else 0)) // 4
        if buy:
            if max(op, proxy) > cap or max(op, proxy) >= bound:
                continue
        elif min(op, proxy) <= bound:
            continue
        n = min(remaining, (vol // (divisor * 10)) * 10) if divisor else remaining
        if n <= 0:
            continue
        parts.append(
            {
                "date": day,
                "time": stamp,
                "qty": n,
                "price": proxy,
                "bad": min(hi, cap) if buy else lo,
                "volume": vol,
                "qc": qc,
            }
        )
        remaining -= n
        if not remaining:
            break
    return parts


def value(parts, rate, field="price"):
    return sum(p["qty"] * p[field] * rate for p in parts)


def ref_price(q, i):
    while DS[i - 1] not in q:
        i -= 1
        assert i > 0
    return q[DS[i - 1]][1]


def run(tickets, dates, book, q, bars, divisor):
    pending = defaultdict(list)
    for t in tickets:
        if t["leg"] in book and t["base"] >= dates[0]:
            pending[t["entry"]].append(t)
    cash = INITIAL
    nav = []
    orders = []
    pos = {}
    for d in dates:
        i = IX[d]
        assigned = set()
        slots = cash // SLOT
        for t in pending[d]:
            k = t["code"]
            o = dict(t)
            orders.append(o)
            if k in pos or k in assigned:
                o.update(status="occupied")
            elif slots == 0:
                o.update(status="cash")
            else:
                assigned.add(k)
                slots -= 1
                cap = m.mill(t["cap"])
                wanted = SLOT // (cap * BUY_RATE * 10) * 10
                fills = execute(
                    bars.get((k, d), []), d, ref_price(q[k], i), wanted, divisor, cap
                )
                qty = sum(p["qty"] for p in fills)
                o.update(wanted=wanted, qty=qty, status="miss")
                if qty == 0:
                    continue
                cost = value(fills, BUY_RATE)
                assert 0 < cost <= SLOT and cost <= cash
                cash -= cost
                target = DS[i + (10 if t["leg"] == "N" else 5)]
                o.update(
                    status="fill",
                    buys=fills,
                    sales=[],
                    cost=cost,
                    target=target,
                    remaining=qty,
                )
                pos[k] = o
        mark = 0
        for k, o in list(pos.items()):
            if d >= o["target"]:
                age = i - IX[o["target"]]
                parts = execute(
                    bars.get((k, d), []),
                    d,
                    ref_price(q[k], i),
                    o["remaining"],
                    divisor,
                    later=age > 0,
                )
                o["sales"].extend(parts)
                cash += value(parts, SELL_RATE)
                o["remaining"] -= sum(p["qty"] for p in parts)
                if not o["remaining"] or age == 10:
                    o.update(
                        end=d,
                        delay=age,
                        residual=m.mill(ref_price(q[k], i + 1)) * o["remaining"] * 1000,
                        pnl=value(o["sales"], SELL_RATE) - o["cost"],
                        adverse=value(o["sales"], SELL_RATE, "bad")
                        - value(o["buys"], BUY_RATE, "bad"),
                    )
                    del pos[k]
                    continue
            mark += m.mill(ref_price(q[k], i + 1)) * o["remaining"] * 1000
        nav.append([d, cash, mark, cash + mark])
    assert not pos and cash - INITIAL == sum(o.get("pnl", 0) for o in orders)
    return {"orders": orders, "nav": nav}


def summary(b):
    nav = b["nav"]
    tr = [o for o in b["orders"] if o["status"] == "fill"]
    days = defaultdict(int)
    legs = defaultdict(int)
    for o in tr:
        days[o["entry"]] += o["pnl"]
        legs[o["leg"]] += o["pnl"]
    profit = nav[-1][-1] - INITIAL
    years = (
        date.fromisoformat(nav[-1][0]) - date.fromisoformat(nav[0][0])
    ).days / 365.25
    peak = INITIAL
    dd = 0
    for d, c, mk, v in nav:
        peak = max(peak, v)
        dd = min(dd, v / peak - 1)
    qc = [o for o in tr if any(p["qc"] != "ok" for p in o["buys"] + o["sales"])]
    return {
        "counts": dict(Counter(o["status"] for o in b["orders"])),
        "profit": profit / UNIT,
        "cagr": (1 + profit / INITIAL) ** (1 / years) - 1,
        "dd": dd,
        "invested": mean(mk / v for _, _, mk, v in nav),
        "legs": {k: v / UNIT for k, v in legs.items()},
        "trim5": (profit - sum(sorted(days.values(), reverse=True)[:5])) / UNIT,
        "adverse": sum(o["adverse"] for o in tr) / UNIT,
        "partial": sum(o["qty"] < o["wanted"] for o in tr),
        "afternoon": sum(
            any(p["date"] == o["target"] and p["time"] > "11:30" for p in o["sales"])
            for o in tr
        ),
        "delay": sum(o["delay"] > 0 for o in tr),
        "max_delay": max((o["delay"] for o in tr), default=0),
        "residual": sum(o["residual"] for o in tr) / UNIT,
        "unresolved": sum(bool(o["remaining"]) for o in tr),
        "bad_qc": len(qc),
        "bad_qc_profit": sum(o["pnl"] for o in qc) / UNIT,
    }


def main():
    tickets = m.read(HERE / "tickets.json.gz")
    _, q, *_ = market()
    stats = {}
    paths = {}
    for scale in PERIODS:
        bars = index_bars(scale, q)
        for s, first in PERIODS.items():
            if scale not in (60, s):
                continue
            for div in [0, 100, 1000] if s == 60 else [100, 1000]:
                label = f"{first}_{scale}_{div}"
                books = {
                    k: run(tickets, DS[IX[first] :], k, q, bars, div) for k in BOOKS
                }
                paths[label] = books
                results = {k: summary(b) for k, b in books.items()}
                r = results["NMR"]
                r["increment"] = {
                    k: r["profit"] - results["NMR".replace(k, "")]["profit"]
                    for k in "NMR"
                }
                stats[label] = results
                print(
                    label,
                    r["counts"],
                    r["partial"],
                    r["delay"],
                    round(r["profit"]),
                    round(r["increment"]["M"]),
                    flush=True,
                )
    m.write(HERE / "results.json", stats)
    m.write(HERE / "books.json.gz", paths)


if __name__ == "__main__":
    main()
