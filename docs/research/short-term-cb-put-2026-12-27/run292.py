"""L-292. Choose instruments on prior-close information before executing orders."""

from bisect import bisect_left
from collections import Counter, defaultdict
from decimal import Decimal
from statistics import mean

import numpy as np
import pandas as pd

from pdf292 import HERE, load, save

# isort: split
from events209 import DS, IX, eligible, market, rank_pairs, write
from trade209 import book, trade

MONTHS = pd.period_range("2018-01", "2026-11", freq="M")
RULES = ["IN", "INnear", "OUT", "OUTnear"]


def dates(row):
    return {"IN": IX[row["start"]], "OUT": IX[row["end"]] + 1}


def near(close, offer):
    return Decimal(str(close)) <= Decimal(str(offer)) * Decimal("1.05")


def selection(info, q, em):
    queue = defaultdict(list)
    for r in load("windows.csv"):
        for tag, i in dates(r).items():
            queue[i, tag].append(r)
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
                "near": "",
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
            r.update(close=p, parity=y, size=size, near=near(p, event["price"]))
            peers = rank_pairs(
                k, {u: z for u, z in pool.items() if u == k or u not in known}
            )
            if not peers or min(map(len, peers)) < 5:
                r["status"] = "few"
                continue
            r.update(status="ok", A=" ".join(peers[0]), B=" ".join(peers[1]))
    return out


def crosses(issue, t):
    if "buy" not in t:
        return False
    return any(
        IX[t["entry"]] < bisect_left(DS, str(year) + issue[4:]) <= IX[t["end"]]
        for year in range(int(t["entry"][:4]), int(t["end"][:4]) + 1)
    )


def execute(r, q, info):
    k = r["code"]
    a, b = r["A"].split(), r["B"].split()
    names = sorted({k, *a, *b})
    i = IX[r["entry"]]
    main, late = [{u: trade(q[u], i, 5, w) for u in names} for w in (0, 1)]
    t = main[k]
    ref = mean(main[u]["gross"] for u in b)
    return {
        **r,
        "primary": main,
        "late": late,
        "outcome": t["status"],
        "net": t["net"],
        "gross": t["gross"],
        "gap": t["gap"],
        "diffA": t["net"] - mean(main[u]["gross"] for u in a),
        "diffB": t["net"] - ref,
        "equal": t["net"] - mean(main[u]["net"] for u in b),
        "double": t["double"] - ref,
        "delay": late[k]["net"] - mean(late[u]["gross"] for u in b),
        "coupon": any(crosses(info[u]["issue"], main[u]) for u in [k, *b]),
        "unresolved": sum(z["status"] == "unresolved" for z in main.values()),
    }


def infer(rows, key):
    n = len(rows)
    diff = np.array([z[key] for z in rows])
    mu = diff.mean()
    sums = np.zeros(len(MONTHS))
    for r, s in zip(rows, diff - mu, strict=True):
        sums[MONTHS.get_loc(r["entry"][:7])] += s
    se = np.linalg.norm(np.convolve(sums, np.ones(4))) / 2 / n
    blocks, extra = divmod(len(sums), 4)
    rng = np.random.default_rng(292)
    starts = rng.integers(len(sums), size=(19999, blocks + 1))
    cs = np.r_[0.0, np.cumsum(np.r_[sums, sums[:4]])]
    w = starts[:, -1]
    boot = (
        (cs[starts[:, :blocks] + 4] - cs[starts[:, :blocks]]).sum(1)
        + cs[w + extra]
        - cs[w]
    ) / n
    return {
        "mean": mu,
        "se": se,
        "t": mu / se if se else None,
        "p": (1 + int((boot >= mu).sum())) / 20000 if se else 1,
        "interval": list(mu - np.quantile(boot, [0.975, 0.025])),
    }


def group(rows):
    return {"n": len(rows), "delta": mean(r["diffB"] for r in rows) if rows else None}


def describe(rows, account):
    first = {}
    for r in rows:
        first.setdefault(r["code"], r)
    a, b = infer(rows, "diffA"), infer(rows, "diffB")
    return {
        "n": len(rows),
        "months": len({r["entry"][:7] for r in rows}),
        "status": dict(Counter(r["outcome"] for r in rows)),
        "unresolved": sum(z["unresolved"] for z in rows),
        "account": account["summary"],
        "A": a,
        "B": b,
        "p": max(a["p"], b["p"]),
        "median": float(np.median([r["net"] for r in rows])),
        "positive": sum(z["net"] > 0 for z in rows),
        "gap": mean(z["gap"] for z in rows if z["gap"] is not None),
        **{
            k: mean(r[k] for r in rows)
            for k in ["gross", "net", "equal", "double", "delay"]
        },
        "early": group([r for r in rows if r["entry"] < "2023"]),
        "late": group([r for r in rows if r["entry"] >= "2023"]),
        "ex": group([r for r in rows if not r["coupon"]]),
        "first": group(list(first.values())),
        "drop": group(sorted(rows, key=lambda z: z["diffB"])[:-5]),
    }


def screen(r):
    return bool(
        r["n"] >= 80
        and r["months"] >= 30
        and min(r["early"]["n"], r["late"]["n"]) >= 20
        and r["status"].get("exit", 0) / r["n"] >= 0.9
        and not r["unresolved"]
        and r["net"] > 0
        and all(r[k]["mean"] >= 0.003 and (r[k]["t"] or 0) >= 3 for k in ("A", "B"))
        and r["holm"] <= 0.05
        and min(
            r["double"],
            r["delay"],
            r["account"]["after"],
            *[r[k]["delta"] or 0 for k in ("early", "late", "ex", "first", "drop")],
        )
        > 0
    )


def run():
    info, q, em, _ = market()
    chosen = selection(info, q, em)
    save("selection.csv", chosen)
    orders = [execute(r, q, info) for r in chosen if r["status"] == "ok"]
    write(HERE / "orders.json.gz", orders)
    stats, books = {}, {}
    for rule in RULES:
        rows = [
            z
            for z in orders
            if z["stage"] == rule.removesuffix("near")
            and ("near" not in rule or z["near"])
        ]
        books[rule] = book(rows)
        stats[rule] = describe(rows, books[rule])
    last = 0
    for j, r in enumerate(sorted(stats.values(), key=lambda z: z["p"])):
        last = min(1, max(last, (4 - j) * r["p"]))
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
