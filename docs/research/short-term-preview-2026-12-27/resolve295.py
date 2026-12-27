"""Collect all parent pages as well as conflicting 2021 month responses for coverage diagnostics."""

import calendar
import gzip
import json
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path

import fetch295 as f
from coverage295 import index, merge, write

HERE = f.HERE
ROOT = Path("/tmp/bw295")


def repeat(month):
    first = date(2021, month, 1)
    end = date(2021, month, calendar.monthrange(2021, month)[1])
    allpages = []
    for turn in range(3):
        f.CACHE = ROOT / f"recheck{turn}"
        f.CACHE.mkdir(exist_ok=True)
        allpages.append([f.get(first, end, 1)])
    n = max(p[0]["count"] for p in allpages)
    for turn, pages in enumerate(allpages):
        f.CACHE = ROOT / f"recheck{turn}"
        with ThreadPoolExecutor(3) as pool:
            items = list(
                pool.map(lambda i: f.get(first, end, i), range(2, (n + 29) // 30 + 1))
            )
        pages.extend(items)
        n = max(n, *[q["count"] for q in pages])
    for turn, pages in enumerate(allpages):
        f.CACHE = ROOT / f"recheck{turn}"
        for i in range(len(pages) + 1, (n + 29) // 30 + 1):
            pages.append(f.get(first, end, i))
    print(month, [p[0]["count"] for p in allpages], flush=True)


def read(name):
    return json.loads(gzip.decompress((HERE / (name + ".json.gz")).read_bytes()))


def missing_pages():
    initial, cross = read("initial"), read("cross")
    leaf = {s for p in initial + cross for s in p["hashes"]}
    other = []
    for folder in ["month", "cross", "recheck0", "recheck1", "recheck2"]:
        f.CACHE = ROOT / folder
        for path in sorted(f.CACHE.glob("*.json")):
            a, b, i = path.stem.split("_")
            page = f.get(date.fromisoformat(a), date.fromisoformat(b), int(i))
            if page["hash"] not in leaf:
                other.append({"source": folder, "a": a, "b": b, "num": int(i), **page})
    return other


if __name__ == "__main__":
    for m in (1, 4, 7):
        repeat(m)
    other = missing_pages()
    write("supplement.json.gz", other)
    first, cross = read("initial"), read("cross")
    union = merge(first + other, cross)
    write("announcements.json.gz", union)
    print(len(index(union)), len(index(first)), len(index(cross)), len(index(other)))
