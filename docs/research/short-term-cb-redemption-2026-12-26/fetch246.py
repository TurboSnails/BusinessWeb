"""Archived title search for final redemption reminders and outcomes."""

import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "short-term-cb-decisions-2026-12-25"))
from fetch209 import f, query, write

CACHE = Path("/tmp/L246/cache")
CACHE.mkdir(parents=True, exist_ok=True)
f.CACHE = CACHE
KEYS = ["赎回结果", "赎回 最后", "赎回 最后一次"]
if __name__ == "__main__":
    for i, key in enumerate(KEYS):
        data = query("2010-01-01", "2023-08-11", key)
        write(HERE / f"search{i}.json.gz", data)
