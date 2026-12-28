"""Archive production milestone title queries separately, including split-page coverage."""

import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "short-term-annual-letter-2026-12-27"))
# isort: split
import fetch299 as api

KEYS = {
    "start": "投产",
    "trial": "试生产",
    "resume": "复产",
    "restart": "恢复生产",
    "run": "试运行",
}


def fetch(cache):
    api.HERE = HERE
    for tag, key in KEYS.items():
        api.src.KEY = key
        api.src.CACHE = cache / key
        api.src.CACHE.mkdir(exist_ok=True, parents=True)
        print(key, flush=True)
        with ThreadPoolExecutor(max_workers=4) as pool:
            pages = [p for g in pool.map(api.collect, range(2023, 2010, -1)) for p in g]
        api.archive(tag + ".json.gz", pages)


if __name__ == "__main__":
    fetch(Path(sys.argv[1]))
