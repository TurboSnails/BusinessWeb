"""One opening-hour decision, delayed buy, T+1 exit. No intraday round trip."""

from collections import Counter
from datetime import date
from fractions import Fraction
from math import floor
from statistics import mean, median

from fetch200 import CODES, HERE, QUOTES, START, read, write

RULES = ["U+", "U-", "D+", "D-", "W", "L"]
ALL = "all"
START_INDEX = 20


def tick(v):
    assert abs(v * 1000 - round(v * 1000)) < 1e-6
    return round(v * 1000)


def check(rows, dates, tags):
    assert [x[0] for x in rows] == [d + " " + t for d in dates for t in tags]
    assert all(
        v > 0 and 0 < l <= min(o, c) <= max(o, c) <= h for _, o, h, l, c, v in rows
    )


def inputs():
    raw = read(QUOTES)
    b = read(HERE / "bars.json.gz")
    dates = [x[0] for x in raw["kline"]["510300_fqt0"] if x[0] >= START[60]]
    assert dates == sorted(set(dates)) and len(dates) == 1024
    data = {}
    audit = {}
    for k in CODES:
        rows = b["60"][k]
        check(rows, dates, ["10:30", "11:30", "14:00", "15:00"])
        short = b["30"][k]
        check(
            short,
            [d for d in dates if d >= START[30]],
            ["10:00", "10:30", "11:00", "11:30", "13:30", "14:00", "14:30", "15:00"],
        )
        sub = {short[i][0][:10]: short[i : i + 8] for i in range(0, len(short), 8)}
        daily = {r[0]: r[1:] for r in raw["kline"][k + "_fqt0"]}
        assert not any(v["date"] >= dates[0] for v in raw["fhsp"][k]["splits"])
        div = {v["ex"]: v["per10"] / 10 for v in raw["fhsp"][k]["dividends"]}
        obs = []
        qa = Counter()
        for j, d in enumerate(dates):
            h1, h2, h3, h4 = rows[j * 4 : j * 4 + 4]
            op, cl, hi, lo = daily[d]
            assert 0 < lo <= min(op, cl) <= max(op, cl) <= hi
            gap = abs(tick(h1[1]) - tick(op))
            qa["open_diff"] += gap > 1
            qa["close_diff"] += abs(tick(h4[4]) - tick(cl)) > 1
            qa["outside"] += any(
                tick(h[2]) > tick(hi) + 1 or tick(h[3]) < tick(lo) - 1
                for h in [h1, h2, h3, h4]
            )
            if d in sub:
                a = sub[d]
                qa["overlap"] += 1
                for label, u, v in [
                    ("open", a[0][1], h1[1]),
                    ("signal", a[1][4], h1[4]),
                    ("buy", a[4][1], h3[1]),
                    ("late", a[6][1], h4[1]),
                    ("sell", a[2][1], h2[1]),
                    ("vol", a[0][-1] + a[1][-1], h1[-1]),
                ]:
                    qa["diff_" + label] += u != v
            cash = div.get(d, 0.0)
            obs.append(
                {
                    "open": op,
                    "close": cl,
                    "bar": h1[1],
                    "p1030": h1[4],
                    "volume": h1[5],
                    "buy": h3[1],
                    "late": h4[1],
                    "sell": h2[1],
                    "cash": cash,
                    "ref": daily[dates[j - 1]][1] - cash if j else None,
                    "ok": gap <= 1,
                }
            )
        data[k] = obs
        audit[k] = dict(qa)
    return dates, data, audit


def signal(today, history):
    # No afternoon observations in either input.
    r = {k: Fraction(tick(v["p1030"]), tick(v["bar"])) - 1 for k, v in today.items()}
    m = sum(r.values()) / len(r)
    v = median(today[k]["volume"] / median(history[k]) for k in today)
    hi = min(r, key=lambda k: (-r[k], k))
    lo = min(r, key=lambda k: (r[k], k))
    spread = r[hi] - r[lo]
    selected = {}
    if all(x["ok"] for x in today.values()):
        selected[ALL] = sorted(r)
        if abs(m) >= Fraction(1, 200):
            selected[("U" if m > 0 else "D") + ("+" if v >= 1 else "-")] = sorted(r)
        if spread >= Fraction(1, 100):
            selected["W"] = [hi]
            selected["L"] = [lo]
    return {
        "m": float(m),
        "v": v,
        "spread": float(spread),
        "strong": hi,
        "weak": lo,
        "picks": selected,
    }


def decisions(ds, data):
    out = {}
    for i in range(START_INDEX, len(ds) - 1):
        today = {
            k: {f: q[i][f] for f in ("p1030", "volume", "bar", "ok")}
            for k, q in data.items()
        }
        history = {k: [d["volume"] for d in q[i - 20 : i]] for k, q in data.items()}
        out[i] = signal(today, history)
    return out


def entry(p, guard=0.095):
    return p > 0 and p < 1 + guard - 1e-12


def exit_ok(p, guard=0.095):
    return p > 1 - guard + 1e-12


def trade(q, i, point, guard=0.095):
    t = q[i]
    buy = t[point]
    if not entry(buy / t["ref"], guard):
        return None
    cash = 0.0
    for j in range(i + 1, len(q)):
        cash += q[j]["cash"]
        price = q[j]["sell"]
        if exit_ok(price / q[j]["ref"], guard):
            return {"buy": buy, "sell": price, "end": j, "cash": cash, "failed": False}
    return {"buy": buy, "sell": 0.0, "end": len(q) - 1, "cash": cash, "failed": True}


def leg(q, i, p):
    if not p:
        return {
            "gross": 0.0,
            "net": 0.0,
            "double": 0.0,
            "afternoon": 0.0,
            "overnight": 0.0,
            "morning": 0.0,
            "delay": 0.0,
            "cost": 0.0,
            "fill": 0,
            "failed": 0,
            "extra": 0,
        }
    b, s, c = p["buy"], p["sell"], p["cash"]
    a, z = q[i], q[i + 1]

    def net(fee):
        return (s * (1 - fee) + c) / (b * (1 + fee)) - 1

    g = net(0)
    x = {
        "gross": g,
        "net": net(0.001),
        "double": net(0.002),
        "afternoon": (a["close"] - b) / b,
        "overnight": (z["open"] + z["cash"] - a["close"]) / b,
        "morning": (z["sell"] - z["open"]) / b,
        "delay": (s + c - z["cash"] - z["sell"]) / b,
        "cost": net(0.001) - g,
        "fill": 1,
        "failed": int(p["failed"]),
        "extra": p["end"] - i - 1,
    }
    assert (
        abs(
            sum(x[k] for k in ["afternoon", "overnight", "morning", "delay", "cost"])
            - x["net"]
        )
        < 1e-12
    )
    return x


def positions(ds, data, signals):
    out = {}
    for i, x in signals.items():
        if not x["picks"]:
            continue
        out[i] = {k: {h: trade(data[k], i, h) for h in ["buy", "late"]} for k in CODES}
    return out


def ledger(ds, data, signals, pos, rule, fee=0.001, point="buy"):
    accounts = [
        {"cash": 5e5, "div": 0.0, "inventory": {}, "orders": []} for _ in range(2)
    ]
    counts = Counter()
    path = []
    for i in range(START_INDEX, len(ds)):
        cash = mv = 0.0
        for n, z in enumerate(accounts):
            # A pending sale prevents a new order in the same sleeve that day.
            was_free = not z["inventory"]
            for code, item in list(z["inventory"].items()):
                qty = item["qty"]
                z["div"] += qty * data[code][i]["cash"]
                if item["end"] == i:
                    z["cash"] += qty * item["sell"] * (1 - fee)
                    del z["inventory"][code]
            pick = signals.get(i, {}).get("picks", {}).get(rule, [])
            if pick and n == (i - START_INDEX) % 2:
                counts["requests"] += len(pick)
                if was_free:
                    budget = z["cash"] / len(pick)
                    for code in pick:
                        p = pos[i][code][point]
                        if not p:
                            counts["quote"] += 1
                            continue
                        qty = 100 * floor(
                            budget / (100 * data[code][i]["p1030"] * 1.05 * (1 + fee))
                        )
                        paid = p["buy"] * qty * (1 + fee)
                        if not qty or paid > budget:
                            counts["budget"] += 1
                            continue
                        z["cash"] -= paid
                        assert z["cash"] >= -1e-6
                        days = (
                            date.fromisoformat(ds[p["end"]]) - date.fromisoformat(ds[i])
                        ).days
                        assert days > 0
                        obj = dict(
                            code=code,
                            i=i,
                            date=ds[i],
                            out=ds[p["end"]],
                            qty=qty,
                            paid=paid,
                            carry=paid * days * 0.02 / 365,
                            pnl=qty * (p["sell"] * (1 - fee) + p["cash"]) - paid,
                            **p,
                        )
                        z["orders"].append(obj)
                        z["inventory"][code] = obj
                        counts["filled"] += 1
                else:
                    counts["busy"] += len(pick)
            cash += z["cash"] + z["div"]
            mv += sum(p["qty"] * data[k][i]["close"] for k, p in z["inventory"].items())
        path.append([ds[i], cash, mv, cash + mv])
    orders = sorted(
        [p for z in accounts for p in z["orders"]], key=lambda p: (p["i"], p["code"])
    )
    assert not any(z["inventory"] for z in accounts)
    nav = path[-1][-1]
    assert abs(nav - 1e6 - sum(x["pnl"] for x in orders)) < 1e-5
    years = (
        date.fromisoformat(ds[-1]) - date.fromisoformat(ds[START_INDEX])
    ).days / 365.25
    peak = 1e6
    dd = 0.0
    for day, _, _, value in path:
        peak = max(value, peak)
        dd = min(dd, value / peak - 1)
    stats = {
        "counts": counts,
        "profit": nav - 1e6,
        "cagr": (nav / 1e6) ** (1 / years) - 1,
        "dd": dd,
        "mean_weight": mean(r[2] / r[3] for r in path),
        "after_carry": nav - 1e6 - sum(x["carry"] for x in orders),
        "failed": sum(p["failed"] for p in orders),
    }
    return {"summary": stats, "nav": path, "orders": orders}


def main():
    ds, q, qa = inputs()
    signals = decisions(ds, q)
    p = positions(ds, q, signals)
    books = {r: ledger(ds, q, signals, p, r) for r in RULES + [ALL]}
    print(qa, ds[START_INDEX], ds[-1])
    for r, b in books.items():
        print(r, b["summary"])
    write(HERE / "books.json.gz", books)
    write(HERE / "audit.json", qa)
    write(HERE / "signals.json.gz", {"days": ds, "signals": signals, "positions": p})


if __name__ == "__main__":
    main()
