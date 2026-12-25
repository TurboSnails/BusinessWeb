"""PDF code and decision check for a sample defined without observing returns."""

import hashlib
import re
import sys
import time
from concurrent.futures import ThreadPoolExecutor

from events209 import HERE, load, sample, write
from fetch209 import f


def check(r):
    import pymupdf

    path = f.load(f.PDF + r.path)
    with pymupdf.open(path) as doc:
        text = re.sub(r"\s+", "", "".join(page.get_text() for page in doc))
    code = r.code in text
    phrase = {"P": "提议.{0,12}向下修正", "N": "不向下修正", "R": "不提前赎回"}[r.kind]
    hits = len(re.findall(phrase, text))
    if not code or hits < 2:
        print(r.code, r.id, r.title, hits, text[:140], flush=True)
    return {
        "id": r.id,
        "code": r.code,
        "kind": r.kind,
        "path": r.path,
        "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
        "mentions": hits,
        "found": code,
    }


def main():
    jobs = []
    rows = sample(load())
    assert len(rows) == 45
    with ThreadPoolExecutor(3) as pool:
        for r in rows.itertuples():
            if not (f.CACHE / r.path.split("/")[-1].lower()).exists():
                time.sleep(0.45)
            jobs.append(pool.submit(f.load, f.PDF + r.path))
    for job in jobs:
        job.result()
    result = [check(r) for r in rows.itertuples()]
    write(HERE / "audit.json", result)
    print(
        len(result),
        sum(r["found"] for r in result),
        sum(r["mentions"] >= 2 for r in result),
    )


if __name__ == "__main__":
    if len(sys.argv) > 1:
        sys.path.append(sys.argv[1])
    main()
