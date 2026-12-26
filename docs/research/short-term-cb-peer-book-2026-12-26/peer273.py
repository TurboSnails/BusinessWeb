"""L-273. No future exit volume in reservations or buys. Currency in millionths of CNY."""

import json
from collections import Counter, defaultdict
from datetime import date
from statistics import mean

import numpy as np
from source273 import ROOT, P, dump, read

UNIT = 10**6
SLOT = 100000 * UNIT
START = 10 * SLOT
HOURS = ["10:30", "11:30", "14:00", "15:00"]


def fills(row, d, n, den, cap=None, late=False):
    ref, _, qc, bars = row
    buy = cap is not None
    edge = (ref * (12 if buy else 8) + 5) // 10
    count = Counter(t[0] for t in bars)
    result = []
    for stamp, op, h, l, c, v in sorted(bars):
        if (
            stamp not in HOURS
            or count[stamp] != 1
            or not (v > 0 and 0 < l <= min(op, c) <= max(op, c) <= h)
        ):
            continue
        if not late and stamp < "11:30":
            continue
        if buy and stamp != "11:30":
            continue
        px = (op + h + l + c + 3 * int(buy)) // 4
        if buy and (max(op, px) > cap or max(op, px) >= edge):
            continue
        if not buy and min(op, px) <= edge:
            continue
        sz = min(n, v // (10 * den) * 10)
        if sz:
            result.append(
                {
                    "date": d,
                    "time": stamp,
                    "qty": sz,
                    "price": px,
                    "bad": min(h, cap) if buy else l,
                    "volume": v,
                    "qc": qc,
                }
            )
            n -= sz
        if not n:
            break
    return result


def value(parts, rate, field="price"):
    return sum(b["qty"] * b[field] * rate for b in parts)


def allocate(pending, pos, slots, peers):
    # One peer fund slot is three equal sub-budgets. Keep thirds exact until lot rounding.
    used = set()
    orders = []
    baskets = {}
    log = []
    for t in pending:
        k = t["code"]
        ispeer = peers is not None and t["leg"] == "M"
        o = dict(t)
        if ispeer:
            log.append(o)
        else:
            orders.append(o)
        if k in pos or k in used:
            o["status"] = "occupied"
        elif not slots:
            o["status"] = "cash"
        else:
            slots -= 1
            used.add(k)
            if not ispeer:
                continue
            o.update(status="reserved", bonds={})
            for c in peers[k]:
                if c in pos or (c in used and c not in baskets):
                    o["bonds"][c] = "conflict"
                    continue
                o["bonds"][c] = "merge" if c in baskets else "new"
                used.add(c)
                baskets.setdefault(c, []).append(k)
    for k, parents in sorted(baskets.items()):
        orders.append(
            {
                "code": k,
                "uid": "B" + pending[0]["entry"] + k,
                "leg": "B",
                "entry": pending[0]["entry"],
                "parents": parents,
            }
        )
    return orders, log


def simulate(data, name, den):
    days = data["days"]
    pending = defaultdict(list)
    for r in data["tickets"]:
        if name != "NR" or r["leg"] != "M":
            pending[r["entry"]].append(r)
    tape = data["tape"]
    cash = START
    nav = []
    orders = []
    logs = []
    pos = {}
    for i, d in enumerate(days):
        basket, log = allocate(
            pending[d], pos, cash // SLOT, data["peers"] if name == "NBR" else None
        )
        logs.extend(log)
        orders.extend(basket)
        for o in basket:
            if "status" in o:
                continue
            k = o["code"]
            row = tape[k][d]
            if o["leg"] == "B":
                price = row[0] * 105 // 100
                o["cap"] = price / 1000
                thirds = len(o["parents"])
            else:
                price = round(o["cap"] * 1000)
                thirds = 3
            n = SLOT * thirds // (3 * price * 1003 * 10) * 10
            parts = fills(row, d, n, den, price)
            qty = sum(b["qty"] for b in parts)
            o.update(status="miss", qty=qty, wanted=n)
            if not qty:
                continue
            cost = value(parts, 1003)
            assert cost * 3 <= SLOT * thirds and cash >= cost and k not in pos
            cash -= cost
            j = i + (10 if o["leg"] == "N" else 5)
            o.update(
                status="fill",
                buys=parts,
                sales=[],
                cost=cost,
                target=days[j],
                remaining=qty,
            )
            pos[k] = (j, o)
        mark = 0
        for k, (j, o) in list(pos.items()):
            row = tape[k][d]
            if i >= j:
                parts = fills(row, d, o["remaining"], den, late=i > j)
                o["sales"].extend(parts)
                cash += value(parts, 997)
                o["remaining"] -= sum(b["qty"] for b in parts)
                if not o["remaining"] or i - j == 10:
                    o.update(
                        end=d,
                        delay=i - j,
                        residual=row[1] * o["remaining"] * 1000,
                        pnl=value(o["sales"], 997) - o["cost"],
                        adverse=value(o["sales"], 997, "bad")
                        - value(o["buys"], 1003, "bad"),
                    )
                    del pos[k]
                    continue
            mark += row[1] * o["remaining"] * 1000
        nav.append([d, cash, mark, cash + mark])
    assert not pos and cash == START + sum(r.get("pnl", 0) for r in orders)
    return {"orders": orders, "nav": nav, "slots": logs}


def funding(o):
    weight = sum(
        (date.fromisoformat(b["date"]) - date.fromisoformat(o["entry"])).days * b["qty"]
        for b in o["sales"]
    )
    weight += (
        o["remaining"]
        * (date.fromisoformat(o["end"]) - date.fromisoformat(o["entry"])).days
    )
    return o["cost"] * weight / o["qty"] * 0.02 / 365


def completed(book):
    return [r for r in book["orders"] if r["status"] == "fill"]


def metrics(book):
    trades = completed(book)
    nav = book["nav"]
    curve = np.array([START] + [v[3] for v in nav], dtype=float)
    ret = curve[-1] / START
    length = (date.fromisoformat(nav[-1][0]) - date.fromisoformat(nav[0][0])).days
    r = {
        "pnl": (curve[-1] - START) / UNIT,
        "dd": float((curve / np.maximum.accumulate(curve) - 1).min()),
        "annual": ret ** (365.25 / length) - 1,
        "invested": mean(mark / equity for _, _, mark, equity in nav),
        "filled": len(trades),
        "unresolved": sum(o["remaining"] > 0 for o in trades),
        "funding": sum(funding(o) for o in trades) / UNIT,
        "adverse": sum(o["adverse"] for o in trades) / UNIT,
        "legs": {},
    }
    for leg in sorted({o["leg"] for o in book["orders"]}):
        group = [o for o in trades if o["leg"] == leg]
        r["legs"][leg] = {
            "counts": dict(
                Counter(o["status"] for o in book["orders"] if o["leg"] == leg)
            ),
            "capital": sum(o["cost"] for o in group) / UNIT,
            "pnl": sum(o["pnl"] for o in group) / UNIT,
            "gross": sum(
                value(o["sales"], 1000) - value(o["buys"], 1000) for o in group
            )
            / UNIT,
            "late": sum(o["delay"] > 0 for o in group),
            "partial": sum(o["qty"] < o["wanted"] for o in group),
            "bad": sum(
                any(v["qc"] != "ok" for v in o["buys"] + o["sales"]) for o in group
            ),
        }
    if book["slots"]:
        r["reservations"] = dict(Counter(o["status"] for o in book["slots"]))
        r["reuse"] = dict(
            Counter(v for o in book["slots"] for v in o.get("bonds", {}).values())
        )
    return r


def summarize(v):
    x = np.array(v, dtype=float)
    starts = np.random.default_rng(273).integers(len(x), size=(19999, 7, 1))
    take = ((starts + np.arange(6)) % len(x)).reshape(19999, -1)[:, : len(x)]
    return {
        "total": sum(v),
        "avg": mean(v),
        "ci": np.quantile(x[take].mean(1), [0.025, 0.975]).tolist(),
        "trim": sum(sorted(v)[:-3]),
        "wins": sum(y > 0 for y in v),
        "loss": sum(y < 0 for y in v),
    }


def compare(new, old):
    months = {
        r[0][:7]: {
            "direct": 0,
            "other": 0,
            "net": 0,
            "noPeerFee": 0,
            "adverse": 0,
            "funded": 0,
        }
        for r in new["nav"]
    }
    assert len(months) == 39
    for book, sign in [(new, 1), (old, -1)]:
        for r in completed(book):
            g = months[r["entry"][:7]]
            pnl = r["pnl"] * sign / UNIT
            g["direct" if r["leg"] in ("M", "B") else "other"] += pnl
            g["net"] += pnl
            g["adverse"] += r["adverse"] * sign / UNIT
            g["funded"] += pnl - funding(r) * sign / UNIT
            g["noPeerFee"] += (
                pnl
                if r["leg"] != "B"
                else (value(r["buys"], 1000) - value(r["sales"], 1000)) / UNIT
            )
    for g in months.values():
        for k in g:
            if abs(g[k]) < 1e-7:
                g[k] = 0
        assert abs(g["direct"] + g["other"] - g["net"]) < 1e-5
    return {
        "months": months,
        "stats": {
            k: summarize([v[k] for v in months.values()])
            for k in next(iter(months.values()))
        },
        "annual": {
            y: sum(v["net"] for d, v in months.items() if d.startswith(y))
            for y in ("2023", "2024", "2025", "2026")
        },
    }


def main():
    data = read(ROOT / "input.json.gz")
    original = read(P / "books.json.gz")
    runs = {}
    stats = {}
    for den in [100, 1000]:
        out = {}
        for name in ("NMR", "NR", "NBR"):
            b = simulate(data, name, den)
            if name != "NBR":
                base = original[f"2023-09-18_60_{den}"][name]
                for k in ("orders", "nav"):
                    assert len(b[k]) == len(base[k])
                    for x, y in zip(b[k], base[k], strict=True):
                        assert x == y, (name, k, x, y)
            out[name] = b
        runs[den] = out
        stats[den] = {name: metrics(b) for name, b in out.items()}
        stats[den]["delta"] = compare(out["NMR"], out["NBR"])
        print(den, stats[den]["NBR"], stats[den]["delta"]["stats"]["net"])
    dump(ROOT / "books.json.gz", runs)
    (ROOT / "results.json").write_text(
        json.dumps(stats, indent=1, allow_nan=False) + "\n"
    )


if __name__ == "__main__":
    main()
