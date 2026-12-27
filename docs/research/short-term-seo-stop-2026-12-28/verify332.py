"""Supplementary text audit, not a tradable filter. Cache full text outside Git."""

import csv
import gzip
import json
import re
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from docs332 import HERE, docs317


def verify(row):
    if not (docs317.CACHE / row["id"]).exists():
        time.sleep(0.6)
    z = docs317.fetch(row)
    if z.get("error"):
        return z
    s = (docs317.CACHE / (row["id"] + ".txt")).read_text()
    z.update(
        meeting=bool(re.search("说明会|交流会", row["title"])),
        withdraw="撤回" in s,
        evidence=bool(
            re.search(
                "(?:同意|决定|审议通过|拟|审议).{0,24}终止.{0,30}(?:向特定对象发行|非公开发行)",
                s,
            )
        ),
        replacement=bool(re.search("并筹划|及筹划|重新筹划|另行筹划", row["title"])),
    )
    return z


def run(cache):
    docs317.CACHE = cache
    cache.mkdir(exist_ok=True, parents=True)
    with gzip.open(HERE / "events.csv.gz", "rt") as h:
        rows = [r for r in csv.DictReader(h) if r["T"] == "True"]
    with ThreadPoolExecutor(4) as pool:
        out = list(pool.map(verify, rows))
    (HERE / "termination-docs.json").write_text(
        json.dumps(out, indent=2, ensure_ascii=False) + "\n"
    )
    for k in ["codeFound", "meeting", "withdraw", "evidence", "replacement", "error"]:
        print(k, sum(bool(r.get(k)) for r in out))


if __name__ == "__main__":
    run(Path(sys.argv[1]))
