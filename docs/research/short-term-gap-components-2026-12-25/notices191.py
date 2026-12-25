"""Reuse L-183 exact report and timestamp rules, preserving missing documents."""

import csv
import gzip
import json
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor

from components191 import HERE

# isort: split
from match183 import match
from notices183 import batch


def records():
    with (HERE / "reports.csv").open() as stream:
        return list(csv.DictReader(stream))


def fetch():
    groups = defaultdict(list)
    for r in records():
        d = r["announce_date"]
        groups[(d[:4], (int(d[5:7]) - 1) // 3)].append(r)
    todo = [v[i : i + 30] for v in groups.values() for i in range(0, len(v), 30)]
    with ThreadPoolExecutor(2) as pool:
        data = list(pool.map(batch, todo))
    (HERE / "notices.json.gz").write_bytes(
        gzip.compress(json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode(), mtime=0)
    )


def classify():
    idx = defaultdict(dict)
    for response in json.loads(gzip.decompress((HERE / "notices.json.gz").read_bytes())):
        for doc in response["docs"]:
            for code in doc[0]:
                idx[code, doc[2]][doc[1]] = doc
    rows = [r | match(r, idx[r["code"], r["announce_date"]].values()) for r in records()]
    with (HERE / "timing.csv").open("w") as stream:
        w = csv.DictWriter(stream, fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)


if __name__ == "__main__":
    if not (HERE / "notices.json.gz").exists():
        fetch()
    classify()
