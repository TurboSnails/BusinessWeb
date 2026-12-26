"""Fetch issuer filings by CNINFO title, for a coupon calendar check."""

import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "short-term-cb-decisions-2026-12-25"))
from fetch209 import f, query

CACHE = Path("/tmp/L254/cache")
CACHE.mkdir(exist_ok=True, parents=True)
f.CACHE = CACHE
TERMS = ["转 付息"]
if __name__ == "__main__":
    for i, key in enumerate(TERMS):
        out = HERE / f"search{i}.json.gz"
        if out.exists():
            continue
        data = query("2017-12-01", "2026-10-31", key)
        f.write(out, data)
