"""Check the subscription ceiling and dates against the issue PDF; rerun with PyMuPDF."""

import csv
import gzip
import json
import re
import sys
import unicodedata
from hashlib import sha256
from pathlib import Path

import pymupdf

HERE = Path(__file__).resolve().parent
CACHE = Path("/tmp/bw354")


def match(code, r, p):
    file = CACHE / (p["id"] + ".pdf")
    if not file.exists():
        return {}
    raw = file.read_bytes()
    h = sha256(raw).hexdigest()
    dest = CACHE / (h + ".terms")
    if not dest.exists():
        with pymupdf.open(file) as pdf:
            s = "".join(
                re.sub(r"(?m)^\s*\d{1,2}\s*$", "", page.get_text()) for page in pdf
            )
        s = re.sub(r"[\s,]", "", unicodedata.normalize("NFKC", s))
        dest.write_text(s)
    s = dest.read_text()

    def day(k):
        y, m, d = map(int, r[k].split("-"))
        return f"{y}年0?{m}月0?{d}日"

    cap = re.search(
        r"(?:账户|帐户|投资者|单户|转债申购).{0,17}(?:上限|最高|最多|不得超过|不超过).{0,12}(?:1000手|1万张|10000张|100万元)",
        s,
    )
    pay = re.search(day("pay") + r".{0,6}T\+2|T\+2.{0,6}" + day("pay"), s)
    sub = re.search(day("sub") + r".{0,5}T日|T日.{0,5}" + day("sub"), s)
    result = {
        "stock": p["code"] in s,
        "cap": bool(cap),
        "pay": bool(pay),
        "sub": bool(sub),
        "hash": h,
        "offer": p["path"],
    }
    if not all(result.values()):
        print(code, {k: v for k, v in result.items() if not v}, flush=True)
    return result


def main():
    partial = "--partial" in sys.argv
    with gzip.open(
        CACHE / "match_offer.gz" if partial else HERE / "offers.json.gz"
    ) as handle:
        offers = json.load(handle)
    with (HERE / "issues.csv").open() as handle:
        z = {r["code"]: r for r in csv.DictReader(handle)}
    out = {k: match(k, z[k], p) for k, p in offers.items()}
    print(
        "offers",
        len(out),
        "matched",
        sum(bool(v) and all(v.values()) for v in out.values()),
    )
    path = CACHE / "prelim.json" if partial else HERE / "proof.json"
    path.write_text(
        json.dumps(out, ensure_ascii=False, indent=2, sort_keys=True) + "\n"
    )


if __name__ == "__main__":
    main()
