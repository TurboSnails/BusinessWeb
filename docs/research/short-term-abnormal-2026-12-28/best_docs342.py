"""Download the supplementary sample of abnormal trading announcements. No text in archived metadata."""

import csv
import json
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "short-term-drug-2026-12-27"))
import docs317


def fetch(cache):
    docs317.CACHE = cache
    cache.mkdir(exist_ok=True, parents=True)
    with (HERE / "best.csv").open() as f:
        rows = list(csv.DictReader(f))
    with ThreadPoolExecutor(4) as pool:
        z = list(pool.map(docs317.fetch, rows))
    (HERE / "best_docs.json").write_text(
        json.dumps(z, indent=2, ensure_ascii=False) + "\n"
    )
    print(len(z), sum(bool(q.get("codeFound")) for q in z))


if __name__ == "__main__":
    fetch(Path(sys.argv[1]))
