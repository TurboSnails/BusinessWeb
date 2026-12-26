"""Fetch public pre-lockbox CNINFO titles by action, independently of price."""

import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
OLD = HERE.parent / "short-term-cb-decisions-2026-12-25"
sys.path.insert(0, str(OLD))
from fetch209 import f, query, write

CACHE = Path("/tmp/L236/cache")
CACHE.mkdir(exist_ok=True, parents=True)
f.CACHE = CACHE
KEYS = (
    "要约收购报告书",
    "要约收购结果",
    "要约收购期限",
    "要约收购价格",
    "要约收购股份过户",
)
START = "2015-01-01"
END = "2023-08-11"

if __name__ == "__main__":
    out = []
    for i, key in enumerate(KEYS):
        blocks = query(START, END, key)
        out.extend(blocks)
        write(CACHE / f"search{i}.json.gz", blocks)
    write(HERE / "titles.json.gz", out)
