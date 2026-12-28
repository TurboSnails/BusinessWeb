"""Recover issue size from pre-subscription PDFs. Rebuild with uv run --with pymupdf."""

import csv
import gzip
import hashlib
import json
import re
import unicodedata
import urllib.request
from decimal import Decimal
from pathlib import Path

import pymupdf

HERE = Path(__file__).resolve().parent
BASE = HERE.parent / "short-term-cb-lottery-2026-12-28"
CACHE = Path("/tmp/bw354")


def amount(text):
    candidates = []
    for m in re.finditer(r"([0-9]+(?:\.[0-9]+)?)([亿万]?)元", text):
        v = Decimal(m[1]) * {"亿": 10**8, "万": 10000, "": 1}[m[2]]
        if v >= 50000000 and v % 100 == 0:
            candidates.append(int(v))
    # Require repetition in yuan AND independently printed bond or lot count.
    quantities = set()
    for m in re.finditer(r"([0-9]+(?:\.[0-9]+)?)(万?)(张|手)", text):
        quantities.add(
            Decimal(m[1])
            * ({"万": 10000, "": 1}[m[2]])
            * (100 if m[3] == "张" else 1000)
        )
    valid = {v for v in candidates if candidates.count(v) >= 2 and v in quantities}
    assert len(valid) == 1, valid
    return valid.pop()


def read(path):
    with gzip.open(path) as f:
        return json.load(f)


def main():
    CACHE.mkdir(exist_ok=True)
    offers = read(BASE / "offers.json.gz")
    proof = json.loads((BASE / "proof.json").read_text())
    check = read(HERE.parent / "short-term-cb-supply-2026-12-25/supply.json.gz")
    rows = []
    with (BASE / "issues.csv").open() as f:
        for row in csv.DictReader(f):
            k = row["code"]
            p = offers[k]
            assert p["date"] < row["sub"] and p["path"] == proof[k]["offer"]
            path = CACHE / (p["id"] + ".pdf")
            if not path.exists():
                with urllib.request.urlopen(
                    "https://static.cninfo.com.cn/" + p["path"], timeout=25
                ) as response:
                    raw = response.read()
                assert hashlib.sha256(raw).hexdigest() == proof[k]["hash"]
                path.write_bytes(raw)
            assert hashlib.sha256(path.read_bytes()).hexdigest() == proof[k]["hash"]
            with pymupdf.open(path) as pdf:
                s = "".join(
                    re.sub(r"(?m)^\s*\d{1,2}\s*$", "", page.get_text()) for page in pdf
                )
            text = re.sub(r"[\s,]", "", unicodedata.normalize("NFKC", s))
            try:
                v = amount(text)
            except AssertionError:
                print(k, flush=True)
                raise
            if k in check:
                assert check[k]["face"] == v
            rows.append([k, p["date"], p["path"], v, int(k in check)])
    with (HERE / "amounts.csv").open("w", newline="") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(["code", "date", "offer", "face", "cross"])
        w.writerows(rows)
    print(len(rows), sum(r[-1] for r in rows))


if __name__ == "__main__":
    main()
