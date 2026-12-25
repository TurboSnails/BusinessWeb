"""A single cash balance. Reserved ticket amounts never recycle on the same day."""

import datetime as dt
import math
from collections import defaultdict

import numpy as np
from market196 import HERE, OLD, STAGES, read, write

FEES = (15, 30, 50, 100)


def calendars():
    parts = {}
    for k, (prefix, start, _) in STAGES.items():
        parts[k] = [d for d in read(OLD / (prefix + "calendar.json")) if d >= start]
    a, b = parts.values()
    assert [d for d in a if d >= b[0]] == [d for d in b if d <= a[-1]]
    parts["all"] = sorted(set(a + b))
    return parts


def run(days, rows, bps):
    fee = bps / 10000
    flows = np.zeros(len(days))
    market = np.zeros_like(flows)
    reserved = defaultdict(list)
    ix = {d: i for i, d in enumerate(days)}
    for r in rows:
        reserved[r["entry"]].append(r)
    orders = []
    skipped = []
    path = []
    money = 1e6
    for j, d in enumerate(days):
        group = sorted(reserved[d], key=lambda x: (-x["size"], x["code"]))
        slots = math.floor(money / 1e5)
        skipped.extend(x["code"] for x in group[slots:])
        invested = 0.0
        for x in group[:slots]:
            if "buy" not in x:
                continue
            qty = math.floor(10000 / (x["cap"] * (1 + fee))) * 10
            z = ix[x["end"]]
            pay = qty * x["buy"] * (1 + fee)
            sale = qty * x["sell"] * (1 - fee)
            invested += pay
            flows[z] += sale
            market[j:z] += qty * np.array(x["marks"])
            assert z >= j + 10 and 0 < pay <= 1e5 + 1e-6
            n = (dt.date.fromisoformat(x["end"]) - dt.date.fromisoformat(d)).days
            orders.append(
                {
                    "date": x["date"],
                    "entry": d,
                    "end": x["end"],
                    "venue": x["venue"],
                    "code": x["code"],
                    "qty": qty,
                    "cost": pay,
                    "pnl": sale - pay,
                    "carry": pay * 0.02 * n / 365,
                    "turnover": qty * (x["buy"] + x["sell"]),
                    "gross_pnl": qty * (x["sell"] - x["buy"]),
                }
            )
        assert invested <= money + 1e-6
        money += flows[j] - invested
        path.append([d, money, float(market[j]), float(money + market[j])])
    assert market[-1] == 0 and abs(money - 1e6 - sum(x["pnl"] for x in orders)) < 1e-5
    equity = np.array([x[3] for x in path])
    draw = equity / np.maximum.accumulate(equity) - 1
    end = int(np.argmin(draw))
    start = int(np.argmax(equity[: end + 1]))
    years = (
        dt.date.fromisoformat(days[-1]) - dt.date.fromisoformat(days[0])
    ).days / 365.25
    summary = {
        "trades": len(orders),
        "profit": money - 1e6,
        "after_interest": money - 1e6 - sum(x["carry"] for x in orders),
        "cagr": (money / 1e6) ** (1 / years) - 1,
        "drawdown": float(draw[end]),
        "peak": days[start],
        "trough": days[end],
        "mean_weight": float(np.mean(market / equity)),
        "max_weight": float(np.max(market / equity)),
        "breakeven_bps": 10000
        * sum(q["gross_pnl"] for q in orders)
        / sum(q["turnover"] for q in orders),
    }
    return {"summary": summary, "path": path, "orders": orders, "skipped": skipped}


def verify(a, stage):
    old = read(OLD / (STAGES[stage][0] + "execution.json.gz"))
    assert [x["code"] for x in a["orders"]] == old["ledger"]["orders"]
    assert a["skipped"] == old["ledger"]["missed"]
    assert all(x["qty"] == old["orders"][x["code"]]["qty"] for x in a["orders"])
    left, right = a["path"], old["ledger"]["daily"]
    assert [x[0] for x in left] == [x[0] for x in right]
    return float(
        np.max(
            np.abs(np.array([x[1:] for x in left]) - np.array([x[1:] for x in right]))
        )
    )


def main():
    trades = read(HERE / "trades.json.gz")
    audit = {}
    book = {}
    for k, days in calendars().items():
        rows = [r for r in trades if k == "all" or r["stage"] == k]
        book[k] = {str(f): run(days, rows, f) for f in FEES}
        if k != "all":
            audit[k] = verify(book[k]["15"], k)
            assert audit[k] < 1e-6
        print(k, [round(v["summary"]["profit"]) for v in book[k].values()])
    write(HERE / "verification.json", audit)
    write(HERE / "book.json.gz", book)


if __name__ == "__main__":
    main()
