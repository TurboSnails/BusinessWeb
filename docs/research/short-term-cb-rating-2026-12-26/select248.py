"""Cross-sectional features as of close immediately before the order."""

import csv
from collections import Counter, defaultdict
from hashlib import sha256
from statistics import median

from classify248 import DS, HERE, f, save

# isort: split
from events209 import IX, eligible, market, rank_pairs

RULES = "DUNLW"


def load(name):
    with (HERE / name).open() as file:
        return list(csv.DictReader(file))


def windows(rows):
    last = {}
    directions = defaultdict(set)
    blocked = defaultdict(set)
    for r in rows:
        if not r["code"]:
            continue
        blocked[r["entry"]].add(r["code"])
        if r["kind"]:
            directions[r["entry"], r["code"]].add(r["kind"])
    for r in sorted(rows, key=lambda x: (x["entry"], x["stamp"], x["id"])):
        k, d = r["code"], r["entry"]
        if not k:
            r["status"] = r["match"]
        elif not r["kind"]:
            r["status"] = "unclear"
        elif len(directions[d, k]) > 1:
            r["status"] = "conflict"
        elif IX[d] - last.get(k, -100) <= 20:
            r["status"] = "repeat"
        else:
            last[k] = IX[d]
            r["status"] = "pending"
    return blocked


def groups(kind, price, mom, mid):
    return (
        kind
        + ("L" if kind == "N" and price <= 100 else "")
        + ("W" if kind == "N" and mom < mid else "")
    )


def main():
    rows = load("extracted.csv")
    times = f.read(HERE / "times.json.gz")
    fixes = {r["id"]: r for r in load("review.csv")}
    info, q, em, _ = market()
    for r in rows:
        k = r["id"]
        assert times[k]["entry"] == r["entry"]
        r.update(
            kind=r["auto"],
            timing=times[k]["status"],
            rules="",
            A="",
            B="",
            price="",
            parity="",
            size="",
            mom="",
            mid="",
            prev=DS[IX[r["entry"]] - 1],
        )
        if k in fixes:
            fx = fixes[k]
            assert fx["auto"] == r["auto"] and fx["kind"] in ("", "D", "U", "N")
            r["kind"] = fx["kind"]
            r["old"] = fx["old"]
            r["new"] = fx["new"]
        assert r["review"] == "0" or k in fixes
    assert set(fixes) <= {r["id"] for r in rows}
    blocks = windows(rows)
    pool = {}
    for r in rows:
        if r["status"] != "pending":
            continue
        k, day = r["code"], r["entry"]
        i = IX[day]
        if not eligible(k, i, info, q, em):
            r["status"] = "ineligible"
            continue
        d = DS[i - 1]
        if day not in pool:
            pool[day] = {
                u: [
                    q[u][d][1],
                    em[u][d][1],
                    x["size"],
                    q[u][d][1] / q[u][DS[i - 21]][1] - 1,
                ]
                for u, x in info.items()
                if eligible(u, i, info, q, em)
            }
        universe = pool[day]
        r["price"], r["parity"], r["size"], r["mom"] = universe[k]
        r["mid"] = median(x[3] for x in universe.values())
        r["rules"] = groups(r["kind"], r["price"], r["mom"], r["mid"])
        controls = rank_pairs(
            k, {u: x for u, x in universe.items() if u not in blocks[day] or u == k}
        )
        if controls is None:
            r["status"] = "few"
            continue
        a, b = controls
        r.update(A=" ".join(a), B=" ".join(b), status="ok")
    save(HERE / "selection.csv", rows)
    print(Counter(r["status"] for r in rows))
    print(Counter(k for r in rows if r["status"] == "ok" for k in r["rules"]))
    checks = []
    for kind in RULES:
        sub = [r for r in rows if r["status"] == "ok" and kind in r["rules"]]
        for r in sorted(sub, key=lambda r: sha256(r["id"].encode()).hexdigest())[:15]:
            checks.append(
                {
                    key: r[key]
                    for key in [
                        "id",
                        "code",
                        "kind",
                        "rules",
                        "old",
                        "new",
                        "offsets",
                        "path",
                    ]
                }
                | {"group": kind}
            )
    save(HERE / "sample.csv", checks)


if __name__ == "__main__":
    main()
