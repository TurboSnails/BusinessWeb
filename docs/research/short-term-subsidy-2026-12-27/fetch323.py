"""CNINFO independent disclosure-title archive, for date and status checks."""

import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "short-term-annual-letter-2026-12-27"))
# isort: split
import fetch299 as api

if __name__ == "__main__":
    api.HERE = HERE
    api.src.KEY = sys.argv[1]
    api.src.CACHE = Path("/tmp/bw323/query")
    api.src.CACHE = api.src.CACHE / api.src.KEY
    api.src.CACHE.mkdir(exist_ok=True, parents=True)
    with ThreadPoolExecutor(4) as pool:
        pages = [
            p for group in pool.map(api.collect, range(2023, 2009, -1)) for p in group
        ]
    api.archive(sys.argv[2], pages)
