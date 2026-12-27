"""Check receipt wording and date ranges in the 60 deterministic PDF samples."""

import csv
import gzip
import json
import re
import sys
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "short-term-drug-2026-12-27"))
# isort: split
import docs317


def sample(rows):
    return [
        r
        for k in "ABCD"
        for r in sorted(
            (r for r in rows if r["kind"] == k),
            key=lambda r: sha256(r["id"].encode()).hexdigest(),
        )[:15]
    ]


def fetch(r):
    info = docs317.fetch(r)
    if "error" in info:
        return info
    s = (docs317.CACHE / (r["id"] + ".txt")).read_text()
    body = s.split("重要提示", 1)[-1]
    info.update(
        subsidy="政府补助" in body,
        receipt=bool(re.search("到账|到帐|收款|收到|收取|收悉", body)),
        period=bool(re.search("累计|累积|至今|以来|合计|期间", body)),
    )
    return info


def main(cache):
    docs317.CACHE = cache
    cache.mkdir(exist_ok=True, parents=True)
    with gzip.open(HERE / "events.csv.gz", "rt") as f:
        rows = list(csv.DictReader(f))
        chosen = sample(rows)
    outlier = fetch(next(r for r in rows if r["id"] == "1208805133"))
    (HERE / "outlier.json").write_text(
        json.dumps(outlier, ensure_ascii=False, indent=2) + "\n"
    )
    assert len(chosen) == 60
    with ThreadPoolExecutor(3) as pool:
        reports = list(pool.map(fetch, chosen))
    (HERE / "docs.json").write_text(
        json.dumps(reports, ensure_ascii=False, indent=2) + "\n"
    )


if __name__ == "__main__":
    main(Path(sys.argv[1]))
