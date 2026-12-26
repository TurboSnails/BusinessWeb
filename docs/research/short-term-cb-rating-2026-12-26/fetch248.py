"""Fetch issuer filings by CNINFO title, not by current bond rating."""

import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "short-term-cb-decisions-2026-12-25"))
from fetch209 import f, query

CACHE = Path("/tmp/L248/cache")
CACHE.mkdir(exist_ok=True, parents=True)
f.CACHE = CACHE
TERMS = ["评级 下调", "评级 上调", "评级 调整", "评级 变化", "跟踪评级结果"]
if __name__ == "__main__":
    for i, key in enumerate(TERMS):
        out = HERE / f"search{i}.json.gz"
        if out.exists():
            continue
        data = query("2018-01-01", "2026-10-31", key)
        f.write(out, data)
