"""Snapshot CNINFO title search results by date, checking pagination."""

import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
OLD = HERE.parent / "short-term-cb-decisions-2026-12-25"
sys.path.insert(0, str(OLD))
import fetch209 as f


def main():
    f.f.CACHE = Path("/tmp/bw353")
    f.f.CACHE.mkdir(exist_ok=True)
    parts = []
    for year in range(2022, 2027):
        start = max("2022-08-01", f"{year}-01-01")
        end = min("2026-10-31", f"{year}-12-31")
        parts += f.query(start, end, "赎回条件")
        f.write(f.f.CACHE / "progress.gz", parts)
    f.write(HERE / "index.json.gz", parts)


if __name__ == "__main__":
    main()
