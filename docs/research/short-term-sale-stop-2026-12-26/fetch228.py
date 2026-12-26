"""Fetch public pre-lockbox CNINFO titles by action, independently of price."""

import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
OLD = HERE.parent / "short-term-cb-decisions-2026-12-25"
sys.path.insert(0, str(OLD))
from fetch209 import f, query, write

CACHE = Path("/tmp/L228/cache")
CACHE.mkdir(exist_ok=True, parents=True)
f.CACHE = CACHE
KEYS = (
    "终止减持",
    "减持计划提前终止",
    "减持计划提前结束",
    "减持计划提前完成",
    "减持计划提前实施完毕",
)

if __name__ == "__main__":
    out = []
    for i, key in enumerate(KEYS):
        blocks = query("2017-05-27", "2023-08-11", key)
        out.extend(blocks)
        write(CACHE / f"search{i}.json.gz", blocks)
    write(HERE / "titles.json.gz", out)
