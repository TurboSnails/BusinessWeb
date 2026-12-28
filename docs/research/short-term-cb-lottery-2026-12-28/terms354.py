"""Check subscription ceilings and T+2 dates in the original issue announcements."""

import re
import sys
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from threading import Lock

import pandas as pd
from fetch354 import CACHE, HERE, SALE, f, getpdf, read, write

sys.path.insert(0, str(SALE))
import sale314 as sale

EARLY = HERE.parent / "short-term-allot-2026-12-25/titles.json.gz"
locks = defaultdict(Lock)


def query(a, b):
    try:
        with locks[a, b]:
            return f.query(a, b, "可转换公司债券发行公告")
    except AssertionError:
        start, end = map(date.fromisoformat, [a, b])
        if start >= end:
            raise
        mid = start + (end - start) // 2
        from datetime import timedelta

        return query(a, str(mid)) + query(str(mid + timedelta(days=1)), b)


def fetch():
    by_stock = {
        v["codes"][0]: v["stock"]
        for name in ["titles", "numbers"]
        for v in read(HERE / f"{name}.json.gz")
        if v["codes"]
    }
    z = pd.read_csv(HERE / "issues.csv", dtype={"code": str})
    ds, _, _ = sale.prep(sale.load("checks")["issues"])
    out = {}

    def pick(k, sub, rows):
        valid = [
            a
            for a in rows
            if by_stock[k] == a["code"]
            and re.search("(债券|可转债)之?发行公告$", a["title"])
            and 0
            <= (date.fromisoformat(sub) - date.fromisoformat(a["date"])).days
            <= 12
        ]
        if valid:
            return min(valid, key=lambda r: (r["date"], r["id"]))

    early = read(EARLY)["rows"]

    def seek(it):
        k, sub = it
        i = ds.index(sub)
        v = pick(k, sub, early)
        if v:
            return k, v
        for a, b in [(ds[i - 2], ds[i - 2]), (ds[i - 4], sub), (ds[i - 7], ds[i - 5])]:
            items = [
                {
                    "path": r["path"],
                    "code": r["stock"],
                    "id": r["id"],
                    "title": r["title"],
                    "date": r["stamp"][:10],
                }
                for p in query(a, b)
                for r in p["rows"]
            ]
            v = pick(k, sub, items)
            if v:
                return k, v
        return k, None

    with ThreadPoolExecutor(2) as urls, ThreadPoolExecutor(3) as files:
        for k, r in urls.map(seek, zip(z.code, z["sub"], strict=True)):
            if r:
                out[k] = r
                files.submit(getpdf, r)
            else:
                print("missing", k, flush=True)
            if len(out) % 20 == 0:
                print("matched", len(out), flush=True)
                write(CACHE / "match_offer.gz", out)
    write(HERE / "offers.json.gz", out)
    print("covered", len(out))


if __name__ == "__main__":
    CACHE.mkdir(exist_ok=True)
    f.f.CACHE = CACHE
    if "--fetch" in sys.argv:
        fetch()
