"""Freeze quoted prices before computing future returns."""

import csv
import gzip
import json
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from source325 import HERE, prices

sys.path.insert(0, str(HERE.parent / "short-term-drug-2026-12-27"))
# isort: split
import docs317


def load(r):
    out = docs317.fetch(r)
    s = (docs317.CACHE / (r["id"] + ".txt")).read_text() if "error" not in out else ""
    return {
        "id": r["id"],
        "sha256": out.get("sha256"),
        "length": len(s),
        "codeFound": r["code"] in s,
        "quotes": prices(s, r["code"]) if r["kind"] == "S" else [],
    }


def fetch(cache):
    docs317.CACHE = cache
    cache.mkdir(exist_ok=True, parents=True)
    with gzip.open(HERE / "eligible.csv.gz", "rt") as f:
        rows = list(csv.DictReader(f))
    rows = [r for r in rows if r["kind"] == "S"] + sorted(
        (r for r in rows if r["kind"] == "C"),
        key=lambda x: docs317.sha256(x["id"].encode()).hexdigest(),
    )[:15]
    print("PDFs", len(rows), flush=True)
    with ThreadPoolExecutor(4) as pool:
        z = []
        for i, a in enumerate(pool.map(load, rows)):
            z.append(a)
            if i % 50 == 0:
                print(
                    i,
                    sum(len(v["quotes"]) == 1 for v in z),
                    sum(not v["sha256"] for v in z),
                    flush=True,
                )
    (HERE / "docs.json").write_text(json.dumps(z, ensure_ascii=False, indent=2) + "\n")


if __name__ == "__main__":
    fetch(Path(sys.argv[1]))
