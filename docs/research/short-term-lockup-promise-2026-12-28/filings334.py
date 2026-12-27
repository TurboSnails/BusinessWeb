"""Post-result title specificity audit. Retain document metadata and flags only."""

import csv
import gzip
import json
import re
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from docs334 import HERE, docs317


def verify(row):
    info = docs317.fetch(row)
    if "error" in info:
        return info
    s = (docs317.CACHE / (row["id"] + ".txt")).read_text()
    return dict(
        info,
        issue=bool(re.search("非公开发行|向特定对象发行", s)),
        transfer=bool(re.search("协议转让|股权转让", s)),
        terms=bool(re.search("减持|限售|锁定", s[120:])),
    )


def run(cache):
    docs317.CACHE = cache
    cache.mkdir(exist_ok=True, parents=True)
    with gzip.open(HERE / "events.csv.gz", "rt") as f:
        rows = list(csv.DictReader(f))
    with ThreadPoolExecutor(4) as pool:
        records = []
        for i, r in enumerate(pool.map(verify, rows)):
            records.append(r)
            if i % 50 == 0:
                print(i, flush=True)
    (HERE / "filings.json").write_text(
        json.dumps(records, indent=2, ensure_ascii=False) + "\n"
    )
    sample = {r["id"] for r in json.loads((HERE / "docs.json").read_text())}
    (HERE / "review.json").write_text(
        json.dumps(
            [r for r in records if r["id"] in sample], indent=2, ensure_ascii=False
        )
        + "\n"
    )


if __name__ == "__main__":
    run(Path(sys.argv[1]))
