"""Cross-check CNINFO date partitions, then take the union. No price-dependent exclusions."""

import calendar
import gzip
import json
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta

import fetch295 as f

HERE = f.HERE


def write(name, x):
    raw = json.dumps(x, ensure_ascii=False).encode()
    (HERE / name).write_bytes(gzip.compress(raw, mtime=0))


def get_period(d):
    a, b = d
    parts = f.download(a, b)
    out = []
    for p in parts:
        if not p["rows"] and p["a"] != p["b"]:
            lo, hi = map(date.fromisoformat, [p["a"], p["b"]])
            mid = lo + (hi - lo) // 2
            out += f.download(lo, mid) + f.download(mid + timedelta(days=1), hi)
        else:
            out.append(p)
    return out


def index(data):
    out = {}
    for p in data:
        for r in p["rows"]:
            assert r == out.setdefault(r["id"], r)
    return out


def merge(first, second):
    one, two = index(first), index(second)
    for k in one.keys() & two.keys():
        assert all(
            one[k][field] == two[k][field]
            for field in ["stamp", "code", "title", "path"]
        ), k
    table = one | two
    merged = []
    for p in second:
        rows = sorted(
            [r for r in table.values() if p["a"] <= r["stamp"][:10] <= p["b"]],
            key=lambda r: (r["stamp"], r["id"]),
        )
        merged.append({"a": p["a"], "b": p["b"], "counts": [len(rows)], "rows": rows})
    assert sum(len(p["rows"]) for p in merged) == len(table)
    return merged


if __name__ == "__main__":
    f.CACHE = f.CACHE.parent / "cross"
    f.CACHE.mkdir(exist_ok=True)
    intervals = [
        (date(y, m, a), date(y, m, b))
        for y in range(2010, 2024)
        for m in (1, 4, 7, 10)
        if (y, m) <= (2023, 7)
        for a, b in [(1, 10), (11, 20), (21, calendar.monthrange(y, m)[1])]
    ]
    with ThreadPoolExecutor(4) as pool:
        second = [p for sub in pool.map(get_period, intervals) for p in sub]
    write("cross.json.gz", second)
    first = json.loads(gzip.decompress((HERE / "initial.json.gz").read_bytes()))
    allparts = merge(first, second)
    print(len(index(first)), len(index(second)), len(index(allparts)))
    write("announcements.json.gz", allparts)
