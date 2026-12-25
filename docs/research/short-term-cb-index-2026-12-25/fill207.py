"""Price and volume diagnostics for the later M1P executions."""

import sys
import time
from concurrent.futures import ThreadPoolExecutor

import pandas as pd

from events207 import FEE, HERE, data, days, m, read, write

SRC = HERE.parent / "short-term-cb-fill-2026-12-25"
sys.path.insert(0, str(SRC))
import fetch199


def fetch(trades):
    fetch199.CACHE.mkdir(parents=True, exist_ok=True)
    jobs = {}
    with ThreadPoolExecutor(3) as ex:
        for t in trades:
            k = t["code"]
            if not list(fetch199.CACHE.glob(f"??{k}_60.json")):
                time.sleep(0.5)
            jobs[k] = ex.submit(fetch199.fetch, (60, k, [t["entry"], t["end"]]))
    write(HERE / "bars.json.gz", {k: v.result() for k, v in jobs.items()})


def check(k, day, q, b):
    regular = [r for r in b if r[0] <= "15:00"]
    if [r[0] for r in regular] != ["10:30", "11:30", "14:00", "15:00"]:
        return "labels"
    if any(
        not (v > 0 and 0 < l <= min(o, c) <= max(o, c) <= h)
        for _, o, h, l, c, v in regular
    ):
        return "bar"
    if abs(b[0][1] - q[day][0]) > 0.00100001:
        return "open"
    if (
        abs(sum(r[5] for r in b) * (10 if k.startswith("11") else 1) / q[day][2] - 1)
        > 0.05
    ):
        return "volume"
    return "ok"


def main():
    orders = read(HERE / "accounts.json.gz")["M1P"]["orders"]
    trades = [t for t in orders if t["entry"] >= "2024"]
    if "--fetch" in sys.argv:
        fetch(trades)
    bars = read(HERE / "bars.json.gz")
    book = read(HERE / "orders.json.gz")["M1P"]
    roll = {d[:7]: d for d in book}
    ds = days()
    _, quotes, _, _ = data()
    rows = []
    for t in trades:
        k = t["code"]
        q = quotes[k]
        d, e = t["entry"], t["end"]
        a, b = [bars[k]["days"][h] for h in [d, e]]
        row = {
            "code": k,
            "entry": d,
            "end": e,
            "pnl": t["pnl"],
            "qty": t["qty"],
            "start": check(k, d, q, a),
            "stop": check(k, e, q, b),
        }
        rows.append(row)
        if row["start"] != "ok" or row["stop"] != "ok":
            continue
        cap = book[roll[t["month"]]]["trades"][k]["cap"]
        unit = 10 if k.startswith("11") else 1

        def prev(h, q=q):
            j = ds.index(h) - 1
            while ds[j] not in q:
                j -= 1
            return q[ds[j]][1]

        def gain(buy, sell, t=t):
            return t["qty"] * (sell * (1 - FEE) - buy * (1 + FEE))

        if m.mill(b[1][1]) <= m.bound(prev(e), False):
            row["stop"] = "sell_floor"
            continue
        allowed = a[1][1] <= cap and m.mill(a[1][1]) < m.bound(prev(d), True)
        stress = gain(min(cap, a[0][2]), b[0][3])
        row.update(
            late=gain(a[1][1], b[1][1]) if allowed else 0,
            filled=allowed,
            worst=stress if a[0][2] <= cap else min(0, stress),
            buy_fraction=t["qty"] / (a[0][5] * unit),
            sell_fraction=t["qty"] / (b[0][5] * unit),
        )
    x = pd.DataFrame(rows)
    x.to_csv(HERE / "fill.csv", index=False)
    y = x.dropna(subset=["late"])
    result = {
        "n": len(x),
        "pnl": x.pnl.sum(),
        "complete": len(y),
        "covered": y.pnl.sum(),
        "late": y.late.sum(),
        "filled": int(y.filled.sum()),
        "worst": y.worst.sum(),
        "missed": y[y.filled.eq(False)].pnl.sum(),
        "max_buy": y.buy_fraction.max(),
        "max_sell": y.sell_fraction.max(),
        "buy_gt5": int(y.buy_fraction.gt(0.05).sum()),
        "sell_gt5": int(y.sell_fraction.gt(0.05).sum()),
    }
    print(result)
    write(HERE / "fill.json", result)


if __name__ == "__main__":
    main()
