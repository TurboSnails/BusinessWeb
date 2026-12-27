"""Archive CNINFO title indexes. Downloads and raw filings stay outside git."""

import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "short-term-cb-decisions-2026-12-25"))
from fetch209 import f, query, write

CACHE = Path("/tmp/bw292")
CACHE.mkdir(exist_ok=True)
f.CACHE = CACHE
WORDS = ["转债 回售", "可转换公司债券 回售", "转 回售"]


def split(args):
    from datetime import date, timedelta

    k, a, b = args
    try:
        found = query(a, b, k)
        for part in found:
            if len({r["id"] for r in part["rows"]}) != part["n"]:
                raise AssertionError
        return found
    except AssertionError:
        left, right = date.fromisoformat(a), date.fromisoformat(b)
        if left == right:
            raise
        mid = left + (right - left) // 2
        return split((k, a, str(mid))) + split((k, str(mid + timedelta(days=1)), b))


if __name__ == "__main__":
    from concurrent.futures import ThreadPoolExecutor

    for i, k in enumerate(WORDS):
        path = HERE / f"index{i}.json.gz"
        if path.exists():
            continue
        if i == 0:
            write(path, split((k, "2018-01-01", "2026-10-31")))
        else:
            with ThreadPoolExecutor(3) as pool:
                tasks = [
                    (k, str(y) + "-01-01", min(str(y) + "-12-31", "2026-10-31"))
                    for y in range(2018, 2027)
                ]
                out = [p for parts in pool.map(split, tasks) for p in parts]
                write(path, out)
