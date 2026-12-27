"""Download the predetermined sample of distribution announcements. No text in archived metadata."""

import json
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from source336 import titles

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "short-term-drug-2026-12-27"))
import docs317


def fetch(cache):
    docs317.CACHE = cache
    cache.mkdir(exist_ok=True, parents=True)
    rows, stats = titles()
    print(len(rows), stats["tags"], flush=True)
    with ThreadPoolExecutor(4) as pool:
        z = list(pool.map(docs317.fetch, rows))
    (HERE / "docs.json").write_text(json.dumps(z, indent=2, ensure_ascii=False) + "\n")
    print(len(z), sum(bool(q.get("codeFound")) for q in z))


if __name__ == "__main__":
    fetch(Path(sys.argv[1]))
