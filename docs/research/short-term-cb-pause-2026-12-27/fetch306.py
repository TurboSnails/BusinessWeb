"""Search the announcement index for temporary conversion restrictions and resumptions."""

import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "short-term-cb-put-2026-12-27"))
# isort: split
from fetch292 import f, split, write

CACHE = Path("/tmp/bw306")
CACHE.mkdir(exist_ok=True)
f.CACHE = CACHE
WORDS = ["暂停转股", "停止转股", "恢复转股", "转股停牌", "转股连续停牌"]


def main():
    tasks = [
        (k, f"{y}-01-01", min(f"{y}-12-31", "2026-10-31"))
        for k in WORDS
        for y in range(2018, 2027)
    ]
    with ThreadPoolExecutor(4) as pool:
        parts = [p for group in pool.map(split, tasks) for p in group]
    write(HERE / "index.json.gz", parts)


if __name__ == "__main__":
    main()
