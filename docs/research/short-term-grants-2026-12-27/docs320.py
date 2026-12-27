"""Audit a deterministic sample; keep PDF text only in the local cache."""

import csv
import gzip
import json
import re
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from hashlib import sha256
from pathlib import Path

HERE = Path(__file__).resolve().parent
KINDS = "ROP"

sys.path.insert(0, str(HERE.parent / "short-term-drug-2026-12-27"))
# isort: split
import docs317


def sample(rows):
    return [
        r
        for k in KINDS
        for r in sorted(
            (r for r in rows if r["kind"] == k),
            key=lambda r: sha256(r["id"].encode()).hexdigest(),
        )[:15]
    ]


def find_dates(text):
    dates = []
    for m in re.finditer(
        r"授予日(?:期)?(?:为|确定为|:|,为|系|是|即|于|,即|,:|\()?[:(]?([12]\d{3})年(\d{1,2})月(\d{1,2})日",
        text,
    ):
        d = date(*map(int, m.groups())).isoformat()
        if d not in dates:
            dates.append(d)
    return dates


def fetch(r):
    info = docs317.fetch(r)
    if "error" in info:
        return info
    text = (docs317.CACHE / (r["id"] + ".txt")).read_text()
    info["dateCandidates"] = find_dates(text)
    info["instrument"] = (
        "限制性股票" if r["kind"] == "R" else "股票期权" if r["kind"] == "O" else "预留"
    ) in text
    return info


def run(cache):
    docs317.CACHE = cache
    cache.mkdir(exist_ok=True, parents=True)
    with gzip.open(HERE / "events.csv.gz", "rt") as file:
        rows = sample(list(csv.DictReader(file)))
    with ThreadPoolExecutor(3) as pool:
        results = list(pool.map(fetch, rows))
    for i, r in enumerate(results):
        print(
            i,
            r["id"],
            r["kind"],
            r["date"],
            r.get("codeFound"),
            r.get("instrument"),
            r.get("dateCandidates"),
        )
    (HERE / "docs.json").write_text(
        json.dumps(results, indent=2, ensure_ascii=False) + "\n"
    )


if __name__ == "__main__":
    run(Path(sys.argv[1]))
