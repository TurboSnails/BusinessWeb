"""Collect mainland stock-index fund distribution records, without prices."""

import gzip
import hashlib
import json
import re
import subprocess
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
CACHE = Path("/tmp/etf213")
END = "2026-11-27"
BASE = "https://fund.eastmoney.com/Data/funddataIndex_Interface.aspx?dt=8&page={}&rank=DJR&sort=desc&gs=&ftype=%u6307%u6570%u578B-%u80A1%u7968&year="


def write(name, obj):
    b = (
        json.dumps(
            obj,
            ensure_ascii=False,
            indent=None if name.endswith(".gz") else 2,
            allow_nan=False,
        )
        + "\n"
    ).encode()
    (HERE / name).write_bytes(gzip.compress(b, mtime=0) if name.endswith(".gz") else b)


def read(name):
    raw = (HERE / name).read_bytes()
    return json.loads(gzip.decompress(raw) if name.endswith(".gz") else raw)


def get(url, key):
    CACHE.mkdir(exist_ok=True)
    dest = CACHE / key
    if dest.exists():
        return dest.read_bytes()
    data = subprocess.check_output(
        [
            "curl",
            "-fsSL",
            "--compressed",
            "--max-time",
            "25",
            "--retry",
            "2",
            "-A",
            "Mozilla/5.0",
            "-e",
            "https://fundf10.eastmoney.com/",
            url,
        ]
    )
    assert data and len(data) > 40, (url, data[:40])
    dest.write_bytes(data)
    return data


def fetch(i):
    b = get(BASE.format(i), f"index{i}")
    txt = b.decode()
    n, _, p = json.loads(re.search("pageinfo = (.*?);", txt)[1])
    data = json.loads(re.search("jjfh_data=(.*?);", txt)[1])
    assert p == i
    return n, data, hashlib.sha256(b).hexdigest()


def main():
    n, _, _ = fetch(1)
    jobs = []
    with ThreadPoolExecutor(3) as pool:
        for i in range(1, n + 1):
            if not (CACHE / f"index{i}").exists():
                time.sleep(0.35)
            jobs.append(pool.submit(fetch, i))
    rows = []
    hashes = []
    for f in jobs:
        pages, data, sha = f.result()
        assert pages == n
        hashes.append(sha)
        rows.extend(
            r[:6]
            for r in data
            if r[0].startswith(("51", "56", "58", "159")) and r[3] <= END
        )
    print(len(rows), len({r[0] for r in rows}), Counter(r[3][:4] for r in rows))
    write("distribution.json.gz", {"url": BASE, "hashes": hashes, "rows": rows})


if __name__ == "__main__":
    main()
