"""CNINFO title search. Retain parent and child observations before deduplicating."""

import gzip
import json
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from pathlib import Path

HERE = Path(__file__).resolve().parent
PREV = HERE.parent / "short-term-preview-2026-12-27"
sys.path.insert(0, str(PREV))
# isort: split
import fetch295 as src

END = date(2023, 7, 31)
KEY = "年报问询函"


def part(a, b):
    records = []

    def call(page):
        z = src.get(a, b, page)
        records.append({"a": a.isoformat(), "b": b.isoformat(), "page": page, **z})
        return z["count"]

    n = call(1)
    if n <= 600 or a == b:
        for i in range(2, (n + 29) // 30 + 1):
            call(i)
    unique = {r["id"] for z in records for r in z["rows"]}
    if a < b and (len(unique) != n or any(z["count"] != n for z in records)):
        mid = a + (b - a) // 2
        records.extend(part(a, mid))
        records.extend(part(mid + timedelta(days=1), b))
    return records


def collect(y):
    a, b = date(y, 1, 1), min(END, date(y, 12, 31))
    z = part(a, b)
    ids = {r["id"] for p in z for r in p["rows"]}
    print(y, "reported", z[0]["count"], "found", len(ids), "pages", len(z), flush=True)
    return z


def archive(file, data):
    (HERE / file).write_bytes(
        gzip.compress(
            json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode(),
            mtime=0,
        )
    )


def fetch(cache):
    src.CACHE = cache
    src.KEY = KEY
    cache.mkdir(exist_ok=True, parents=True)
    with ThreadPoolExecutor(max_workers=4) as pool:
        pages = [p for block in pool.map(collect, range(2023, 2014, -1)) for p in block]
    archive("pages.json.gz", pages)


if __name__ == "__main__":
    fetch(Path(sys.argv[1]) / KEY)
