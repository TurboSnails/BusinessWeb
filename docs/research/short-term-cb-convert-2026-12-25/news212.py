"""Independent date audit via CNINFO titles, never an input to signal timing."""

import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
R = HERE.parent / "short-term-cb-decisions-2026-12-25"
sys.path.insert(0, str(R))
from fetch209 import CACHE, query, write


def main():
    CACHE.mkdir(exist_ok=True)
    out = []
    for year in range(2018, 2027):
        out.extend(
            query(f"{year}-01-01", min(f"{year}-12-31", "2026-10-31"), "开始转股")
        )
        write(CACHE / "partial212.gz", out)
    write(HERE / "titles.json.gz", out)


if __name__ == "__main__":
    main()
