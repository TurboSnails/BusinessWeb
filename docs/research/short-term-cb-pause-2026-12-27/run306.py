"""Pre-registered two event clocks, each split at 10% prior-close premium."""

from collections import Counter, defaultdict
from decimal import Decimal

from parse306 import HERE, pdf

# isort: split
from run292 import (
    DS,
    IX,
    book,
    describe,
    eligible,
    execute,
    market,
    rank_pairs,
    screen,
    write,
)

RULES = [s + v for s in ("IN", "OUT") for v in ("", "low", "high")]


def low(close, parity):
    return Decimal(str(close)) * 10 <= Decimal(str(parity)) * 11


def cohort(orders, rule):
    return [
        r
        for r in orders
        if rule == r["stage"] or rule == r["stage"] + ("low" if r["low"] else "high")
    ]


def selection(info, q, em):
    queue = defaultdict(list)
    for r in pdf.load("windows.csv"):
        queue[IX[r["entry"]], r["stage"]].append(r)
    out = []
    for (i, tag), items in sorted(queue.items()):
        d = DS[i - 1]
        known = {row["code"] for row in items if row["available"] < DS[i]}
        pool = {
            k: [
                q[k][d][1],
                em[k][d][1],
                x["size"],
                q[k][d][1] / q[k][DS[i - 21]][1] - 1,
            ]
            for k, x in info.items()
            if eligible(k, i, info, q, em)
        }
        for event in items:
            k = event["code"]
            r = {
                **event,
                "stage": tag,
                "entry": DS[i],
                "status": "late",
                "prev": d,
                "close": "",
                "parity": "",
                "size": "",
                "low": "",
                "A": "",
                "B": "",
            }
            out.append(r)
            if event["available"] >= DS[i]:
                continue
            if k not in pool:
                r["status"] = "unavailable"
                continue
            p, y, size, _ = pool[k]
            r.update(close=p, parity=y, size=size, low=low(p, y))
            peers = rank_pairs(
                k, {u: z for u, z in pool.items() if u == k or u not in known}
            )
            if not peers or min(map(len, peers)) < 5:
                r["status"] = "few"
                continue
            r.update(status="ok", A=" ".join(peers[0]), B=" ".join(peers[1]))
    return out


def run():
    info, q, em, _ = market()
    chosen = selection(info, q, em)
    pdf.save("selection.csv", chosen)
    orders = [execute(r, q, info) for r in chosen if r["status"] == "ok"]
    write(HERE / "orders.json.gz", orders)
    stats, books = {}, {}
    for rule in RULES:
        rows = cohort(orders, rule)
        books[rule] = book(rows)
        stats[rule] = describe(rows, books[rule])
    last = 0
    for j, r in enumerate(sorted(stats.values(), key=lambda z: z["p"])):
        last = min(1, max(last, (len(RULES) - j) * r["p"]))
        r["holm"] = last
        r["quantitative"] = screen(r)
    write(HERE / "accounts.json.gz", books)
    write(HERE / "results.json", stats)
    print(Counter((r["stage"], r["status"]) for r in chosen))
    for k, r in stats.items():
        print(
            k,
            r["n"],
            r["status"],
            r["unresolved"],
            *[
                round(r[u] * 100, 3)
                for u in ["net", "gross", "equal", "double", "delay"]
            ],
            round(r["B"]["mean"] * 100, 3),
            round(r["B"]["t"], 3),
            r["holm"],
            round(r["account"]["after"]),
        )


if __name__ == "__main__":
    run()
