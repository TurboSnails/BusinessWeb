"""Fixed title sample and first extension, issuer PDF checks. Run via uvx --from pypdf python."""

import csv
import gzip
import json
import re
import sys
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from pathlib import Path

from titles299 import HERE, source

sys.path.insert(0, str(HERE.parent / "short-term-preview-2026-12-27"))
# isort: split
import pdf295

CACHE = Path("/tmp/bw299/pdf")
pdf295.CACHE = CACHE


def sample():
    with gzip.open(HERE / "events.csv.gz", "rt") as f:
        rows = list(csv.DictReader(f))
    first = {
        (r["code"], r["stamp"][:4]): r
        for r in source()[0]
        if r["kind"] == "delay" and r["before"] == 0
    }
    out = {}
    for rule in ("R0", "R1", "R2", "D1", "D2"):
        chosen = sorted(
            [r for r in rows if r[rule] == "True"],
            key=lambda r: sha256(r["id"].encode()).hexdigest(),
        )[:10]
        assert len(chosen) == 10
        for r in chosen:
            prev = ""
            if rule in ("R1", "R2"):
                x = first[r["code"], r["date"][:4]]
                assert r["firstDelay"] == x["stamp"][:10] < r["date"]
                prev = x["id"]
                out.setdefault(
                    prev, {**x, "date": x["stamp"][:10], "rule": "linked", "paired": ""}
                )
            out[r["id"]] = {**r, "rule": rule, "paired": prev}
    return list(out.values())


def doc(r):
    info = pdf295.doc(r)
    path = CACHE / (r["id"] + ".txt")
    text = path.read_text() if path.exists() else ""
    plain = re.sub(r"[【】〔〕（）()\[\]〈〉《》「」]", "", text)
    numbers = re.findall(
        r"(?:年报问询函|监管问询函|上证公函|上证公监函|年报问询|上证公监|问询函|公函)(?:字)?(?:第)?(20\d\d)(?:年)?第?(\d{1,5})号",
        plain,
    )
    info.update(
        rule=r["rule"],
        paired=r["paired"],
        numbers=sorted({y + "-" + str(int(i)) for y, i in numbers}),
        check=bool(
            re.search("年报|年度报告", plain)
            and "问询" in plain
            and ("回复" in plain or "回函" in plain)
        ),
    )
    return info


def run():
    CACHE.mkdir(exist_ok=True, parents=True)
    with ThreadPoolExecutor(4) as pool:
        items = list(pool.map(doc, sample()))
    (HERE / "pdf.json").write_text(
        json.dumps(items, indent=2, ensure_ascii=False) + "\n"
    )
    print("documents", len(items), "recognized", sum(r["check"] for r in items))


if __name__ == "__main__":
    run()
