"""Archive lockup promise title queries separately, including split-page coverage."""

import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "short-term-annual-letter-2026-12-27"))
# isort: split
import fetch299 as api

KEYS = {
    "promise": "不减持",
    "extend": "自愿延长",
    "lock": "自愿锁定",
    "extra": "追加锁定",
    "restrict": "追加限售",
}


def fetch(cache):
    api.HERE = HERE
    for tag, key in KEYS.items():
        api.src.KEY = key
        api.src.CACHE = cache / key
        api.src.CACHE.mkdir(exist_ok=True, parents=True)
        print(key, flush=True)
        with ThreadPoolExecutor(max_workers=4) as pool:
            pages = [p for g in pool.map(api.collect, range(2023, 2014, -1)) for p in g]
        api.archive(tag + ".json.gz", pages)


if __name__ == "__main__":
    fetch(Path(sys.argv[1]))
