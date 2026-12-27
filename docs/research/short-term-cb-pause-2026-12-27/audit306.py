"""Recheck the rank choices, prices, cash flows and clustered variance."""

from collections import Counter, defaultdict
from statistics import mean

from parse306 import BONDS, HERE, pdf

# isort: split
from audit292 import (
    DS,
    IX,
    attribution,
    check_stats,
    eq,
    market,
    nearest,
    read,
    reason,
    verify_account,
    verify_fill,
    write,
)

MIXED = {("123107", "2025-05"), ("127070", "2026-06"), ("127045", "2024-12")}


def audit():
    info, q, em, _ = market()
    results = read(HERE / "results.json")
    books = read(HERE / "accounts.json.gz")
    orders = read(HERE / "orders.json.gz")
    available = {(z["stage"], z["id"]): z for z in pdf.load("selection.csv")}
    matched = {(z["stage"], z["id"]): z for z in orders}
    by_day = defaultdict(list)
    for r in pdf.load("windows.csv"):
        assert r["available"] < r["entry"]
        by_day[r["stage"], r["entry"]].append(r)
    count = Counter()
    labels = {}
    for (stage, d), items in by_day.items():
        i = IX[d]
        t = DS[i - 1]
        excluded = {r["code"] for r in items}
        valid = {
            k: [
                q[k][t][1],
                em[k][t][1],
                v["size"],
                q[k][t][1] / q[k][DS[i - 21]][1] - 1,
            ]
            for k, v in info.items()
            if reason(k, i, info, q, em) == "ok"
        }
        for r in items:
            k = r["code"]
            key = (stage, r["id"])
            z = available[key]
            why = reason(k, i, info, q, em)
            count[stage + "_" + why] += 1
            if why != "ok":
                assert z["status"] == "unavailable" and key not in matched
                continue
            row = matched[key]
            assert row["prev"] == t and row["entry"] == d and row["code"] == k
            a, b = nearest(
                {u: x for u, x in valid.items() if u not in excluded or u == k}, k
            )
            assert a == row["A"].split() and b == row["B"].split()
            labels[key] = valid[k][0] / valid[k][1] <= 1.10
            assert labels[key] == row["low"]
            for lag, mode in enumerate(["primary", "late"]):
                assert set(row[mode]) == {k, *a, *b}
                for code, trade in row[mode].items():
                    verify_fill(trade, q[code], i, lag)
            eq(row["net"], row["primary"][k]["net"])
            eq(
                row["double"],
                row["primary"][k]["double"]
                - mean(row["primary"][u]["gross"] for u in b),
            )
            eq(
                row["delay"],
                row["late"][k]["net"] - mean(row["late"][u]["gross"] for u in b),
            )
    assert len(labels) == len(matched) == len(orders) and len(available) == sum(
        count.values()
    )
    out = {
        "coverage": dict(count),
        "quotes": sum(len(r["primary"]) * 2 for r in orders),
        "rules": {},
    }
    for tag, z in results.items():
        rows = [
            r
            for r in orders
            if tag.startswith(r["stage"])
            and (
                tag == r["stage"] or tag.endswith("low") == labels[r["stage"], r["id"]]
            )
        ]
        assert z["n"] == len(rows)
        check_stats(rows, z)
        done = verify_account(rows, books[tag])
        top = sorted(done, key=lambda k: -done[k][1])[:5]
        issuers = defaultdict(list)
        for r in rows:
            issuers[BONDS[r["code"]]["CONVERT_STOCK_CODE"], r["entry"]].append(r["net"])
        clean = [r for r in rows if not r["unresolved"]]
        out["rules"][tag] = {
            "top5": top,
            "remaining": sum(v[1] for u, v in done.items() if u not in top),
            "distinct": len(issuers),
            "issuerNet": mean(mean(v) for v in issuers.values()),
            "complete": attribution(clean, done),
            "pure": attribution(
                [r for r in rows if (r["code"], r["entry"][:7]) not in MIXED], done
            ),
            "years": {
                year: attribution(
                    [r for r in rows if r["entry"].startswith(year)], done
                )
                for year in sorted({r["entry"][:4] for r in rows})
            },
        }
    write(HERE / "audit.json", out)
    print(out["coverage"], out["quotes"])
    print(out["rules"]["INlow"])


if __name__ == "__main__":
    audit()
