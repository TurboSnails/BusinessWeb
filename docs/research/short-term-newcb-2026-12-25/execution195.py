"""After-close feasibility audit. Restore the following open on both ends."""

import gzip
import json
import math
from collections import Counter

import pandas as pd
from audit195 import account_check
from newcb195 import FEE, HERE, NEW, START, TICKET, limit, ret, save
from replay195 import FIRST
from stats195 import account


def move(ds, t, data, x):
    k = x["code"]
    i = t + 2
    empty = {"code": k, "qty": 0, "buy_day": ds[i], "net": 0.0, "gross": 0.0}
    if not x["qty"]:
        return empty | {"status": "prior"}
    old = x["quote"]
    day = ds[i]
    cap = min(x["cap"], limit(old, "buy")) if day >= NEW else x["cap"]
    qty = math.floor(TICKET / (cap * 10 * (1 + FEE))) * 10
    if day not in data:
        return empty | {"status": "missing"}
    px = data[day][0]
    if px > cap + 1e-9 or (day >= NEW and px >= limit(old, "buy") - 1e-9):
        return empty | {"status": "rejected"}
    marks = []
    for j in range(i, i + 21):
        s = ds[j]
        if s in data:
            op, c = data[s]
            if j >= i + 10 and (s < NEW or op > limit(old, "sell") + 1e-9):
                sell = op
                break
            old = c
        marks.append(old)
    else:
        sell = 0
        marks.pop()
    return empty | {
        "qty": qty,
        "quote": px,
        "cap": cap,
        "sell_day": s,
        "sell": sell,
        "net": ret(px, sell),
        "gross": sell / px - 1,
        "marks": marks,
        "status": "zero" if not sell else "late" if j > i + 10 else "filled",
    }


def run(prefix):
    ds = json.loads((HERE / (prefix + "calendar.json")).read_text())
    events = json.loads(
        gzip.decompress((HERE / (prefix + "events.json.gz")).read_bytes())
    )
    raw = json.loads(gzip.decompress((HERE / (prefix + "quotes.json.gz")).read_bytes()))
    data = {
        k: {d: (o, c) for d, o, c, v in z if min(o, c, v) > 0} for k, z in raw.items()
    }
    start = FIRST if prefix else START
    ix = {d: i for i, d in enumerate(ds)}
    pairs = []
    rows = []
    orders = {}
    for r in events:
        if r["status"] != "ok":
            continue
        d, k = r["date"], r["code"]
        book = r["ten"]["main"]
        after = {c: move(ds, ix[d], data[c], x) for c, x in book.items()}
        assert all(x["status"] != "zero" for x in after.values())
        x = after[k]
        pairs.append((r, {"main": after}))
        orders[k] = x
        row = {
            "date": d,
            "code": k,
            "exchange": k[:2],
            "close": book[k]["net"],
            "net": x["net"],
            "status": x["status"],
        }
        for h in ["a", "b"]:
            row[h] = x["net"] - sum(after[c]["gross"] for c in r[h]) / 5
        rows.append(row)
    acc = account(pairs, ds, start)
    account_check(acc, [s for s in ds if s >= start], orders)
    tab = pd.DataFrame(rows)

    def describe(g):
        avg = g.groupby("date")[["close", "net", "a", "b"]].mean()
        return {
            "n": len(g),
            "days": len(avg),
            "status": dict(Counter(g.status)),
            **avg.mean().to_dict(),
        }

    save(
        HERE / (prefix + "execution.json.gz"),
        {"ledger": acc, "orders": orders, "rows": rows},
    )
    return {
        "full": describe(tab),
        "sh": describe(tab[tab.exchange == "11"]),
        "sz": describe(tab[tab.exchange == "12"]),
        "account": {
            k: v for k, v in acc.items() if k not in ("daily", "orders", "missed")
        },
    }


if __name__ == "__main__":
    result = {"first": run(""), "later": run("later_")}
    print(result)
    (HERE / "execution.json").write_text(
        json.dumps(result, indent=2, allow_nan=False) + "\n"
    )
