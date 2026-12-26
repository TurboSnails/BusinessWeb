"""Public title searches only. Archive original IDs, effective dates and page hashes."""

import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
OLD = HERE.parent / "short-term-cb-decisions-2026-12-25"
sys.path.insert(0, str(OLD))
from fetch209 import f, query, write

CACHE = Path("/tmp/L240/cache")
CACHE.mkdir(exist_ok=True, parents=True)
f.CACHE = CACHE
KEYS = (
    "持股达到",
    "持股比例达到",
    "增持公司股份达到",
    "增持达到",
    "增持至",
    "持股比例增至",
    "举牌",
    "被动增加",
    "持股比例超过",
)
START = "2015-01-01"
END = "2023-08-11"


def collect(i):
    path = CACHE / f"list{i}.gz"
    if path.exists():
        return f.read(path)
    y = KEYS[i]
    rows = query(START, END, y)
    write(path, rows)
    return rows


if __name__ == "__main__":
    with ThreadPoolExecutor(max_workers=3) as pool:
        blocks = [b for group in pool.map(collect, range(len(KEYS))) for b in group]
    write(HERE / "titles.json.gz", blocks)
