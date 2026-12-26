"""Freeze the actual reset amounts before using any forward bond returns."""

import csv
import re
from bisect import bisect_right
from collections import Counter, defaultdict
from decimal import Decimal
from hashlib import sha256

from pdf253 import CACHE, HERE, candidates, f
from timing253 import day

# isort: split
from classify248 import companies, identify, normalize, save
from events209 import DS, IX, eligible, market, rank_pairs

RULES = "FHS"


def load(name):
    with (HERE / name).open() as file:
        return list(csv.DictReader(file))


def group(old, new):
    a, b = Decimal(old), Decimal(new)
    if not a > b > 0:
        return ""
    return "H" if 5 * b <= 4 * a else "S"


def pair(text):
    def label(side):
        return re.search(
            r"(?:修正|调整|下修|修订)"
            + side
            + r"[^,。;:]{0,18}转股价(?:格)?(?:为|是|:|人民币)*([0-9]+(?:\.[0-9]+)?)元",
            text[:520],
        )

    a, b = map(label, "前后")
    if a and b and a.end() <= b.start() and group(a[1], b[1]):
        return a[1], b[1], f"{a.start(1)} {b.start(1)}"
    return "", "", ""


def extract():
    issuers = companies()
    rows = []
    for v in candidates():
        r = dict(**v, day=day(v))
        r["entry"] = DS[bisect_right(DS, r["day"])]
        t = normalize((CACHE / (v["id"] + ".txt")).read_text())
        r["sha256"] = sha256(
            (CACHE / v["path"].split("/")[-1].lower()).read_bytes()
        ).hexdigest()
        r["code"], r["match"] = identify(r, issuers[r["stock"]], t)
        r["old"], r["new"], r["offsets"] = pair(t)
        rows.append(r)
    save(HERE / "extracted.csv", rows)
    print(len(rows), Counter(x["match"] for x in rows), sum(not x["old"] for x in rows))


def windows(rows):
    last = {}
    blocked = defaultdict(set)
    terms = defaultdict(set)
    for r in rows:
        if r["code"]:
            blocked[r["entry"]].add(r["code"])
            if r["kind"]:
                terms[r["entry"], r["code"]].add((Decimal(r["old"]), Decimal(r["new"])))
    for r in sorted(rows, key=lambda x: (x["entry"], x["stamp"], x["id"])):
        k, d = r["code"], r["entry"]
        if not k:
            r["status"] = r["match"]
        elif not r["kind"]:
            r["status"] = "unclear"
        elif len(terms[d, k]) > 1:
            r["status"] = "conflict"
        elif IX[d] - last.get(k, -100) <= 20:
            r["status"] = "repeat"
        else:
            last[k] = IX[d]
            r["status"] = "pending"
    return blocked


def main():
    rows = load("extracted.csv")
    times = f.read(HERE / "times.json.gz")
    fixes = {r["id"]: r for r in load("review.csv")}
    for r in rows:
        key = r["id"]
        assert times[key]["entry"] == r["entry"]
        if key in fixes:
            for field in ["code", "old", "new"]:
                r[field] = fixes[key][field]
        else:
            assert r["old"] and r["code"], key
        r.update(
            kind=group(r["old"], r["new"]) if r["old"] else "",
            timing=times[key]["status"],
            rules="",
            A="",
            B="",
            price="",
            parity="",
            size="",
            mom="",
            prev=DS[IX[r["entry"]] - 1],
        )
    assert set(fixes) <= {r["id"] for r in rows}
    info, q, em, _ = market()
    blocks = windows(rows)
    issuers = companies()
    for r in rows:
        if not r["code"] and r["match"] == "multiple":
            blocks[r["entry"]].update(
                k for k, (name, _) in issuers[r["stock"]].items() if name in r["title"]
            )
        if r["code"]:
            assert r["code"] in issuers[r["stock"]]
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
        r["rules"] = "F" + r["kind"]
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


if __name__ == "__main__":
    import sys

    if "--pdf" in sys.argv:
        extract()
    else:
        main()
