"""Optional source refresh with PyMuPDF. Analysis itself uses archived terms.csv."""

import csv
import gzip
import hashlib
import json
import re
import subprocess
import sys
import time
import unicodedata
from decimal import Decimal as D
from pathlib import Path

HERE = Path(__file__).resolve().parent
OLD = HERE.parent / "short-term-cb-history-2026-12-28"
NEW = HERE.parent / "short-term-cb-lottery-2026-12-28"
BASE = "https://static.cninfo.com.cn/"
# For these PDFs text extraction misses the relevant digits. Page 2 discloses lots per share.
VISUAL = {"118030": "0.003508", "118032": "0.011774", "118033": "0.005395"}
CHANGES = {
    "113031": ("1.753", "1.787", "finalpage/2020-01-10/1207237631.PDF"),
    "118071": ("3.738", "3.737", "finalpage/2026-06-19/1225379740.PDF"),
}


def read(file):
    with gzip.open(file) as f:
        return json.load(f)


def register():
    rows = read(HERE.parent / "short-term-allot-2026-12-25/issues.json.gz")["rows"]
    rows += read(HERE / "register.json.gz")["rows"]
    return {x["SECURITY_CODE"]: x for x in rows}


def document(path, cache, h=None):
    name = path.split("/")[-1].lower()
    cache.mkdir(parents=True, exist_ok=True)
    target = cache / name
    if h and "--refresh" not in sys.argv and (cache / (h + ".terms")).exists():
        return (cache / (h + ".terms")).read_text(), h
    if not target.exists():
        time.sleep(0.45)
        raw = subprocess.check_output(
            [
                "curl",
                "--compressed",
                "--retry",
                "2",
                "--max-time",
                "25",
                "-A",
                "Mozilla/5.0",
                "-fsSL",
                BASE + path,
            ]
        )
        assert raw.startswith(b"%PDF")
        target.write_bytes(raw)
    raw = target.read_bytes()
    sha = hashlib.sha256(raw).hexdigest()

    import pymupdf

    with pymupdf.open(target) as pages:
        s = "".join(
            re.sub(r"(?m)^\s*\d{1,2}\s*$", "", page.get_text())
            for page in list(pages)[: 32 if cache.name == "bw356" else None]
        )
    normalized = re.sub(
        r"[\s,，]" if cache.name == "bw356" else r"[\s,]",
        "",
        unicodedata.normalize("NFKC", s),
    )
    if h and sha != h:
        expected = json.loads((HERE / "textHashes.json").read_text())[h]
        assert hashlib.sha256(normalized.encode()).hexdigest() == expected, (
            path,
            sha,
            h,
        )
        print("Identical extracted text", path, sha, flush=True)
    return normalized, h or sha


def quoted(k, text):
    vals = {D(v) for v in re.findall(r"每股(?:优先)?配(?:售)?(\d+\.?\d*)元", text)}
    if vals:
        method = "yuan"
    elif k in VISUAL:
        vals = {D(VISUAL[k]) * 1000}
        method = "page2"
    else:
        vals = {D(v) * 1000 for v in re.findall(r"每股(0\.\d+)手计算", text)}
        method = "lots"
    assert len(vals) == 1, (k, vals)
    return vals.pop(), method


def extract(k, item, folder, reg):
    path = item["offer"]
    sha = item.get("hash", item.get("offerHash"))
    s, _ = document(path, folder, sha)
    expected = json.loads((HERE / "textHashes.json").read_text())[sha]
    assert hashlib.sha256(s.encode()).hexdigest() == expected, k
    per, method = quoted(k, s)
    stock = reg["CONVERT_STOCK_CODE"]
    sub = reg["PUBLIC_START_DATE"][:10]
    day = reg["SECURITY_START_DATE"][:10]
    assert day < sub and path.split("/")[1] <= (sub if k == "128090" else day)
    for d in (day, sub):
        y, m, day_of_month = map(int, d.split("-"))
        assert re.search(f"{y}年0?{m}月0?{day_of_month}日", s), k
    assert stock in s and "优先配售" in s and "足额" in s, k
    final = per
    change = check = ""
    if k in CHANGES:
        before, after, change = CHANGES[k]
        assert per == D(before) and change.split("/")[1] <= sub
        updated, check = document(change, folder)
        assert after in updated and stock in updated
        final = D(after)
    assert final == D(str(reg["FIRST_PER_PREPLACING"])), (
        k,
        final,
        reg["FIRST_PER_PREPLACING"],
    )
    return [k, stock, day, sub, per, final, method, path, sha, change, check]


def main():
    reg = register()
    out = []
    for root, num in ((OLD, 356), (NEW, 354)):
        proof = json.loads((root / "proof.json").read_text())
        for k, item in proof.items():
            out.append(extract(k, item, Path(f"/tmp/bw{num}"), reg[k]))
            if len(out) % 100 == 0:
                print(len(out), flush=True)
    assert len(out) == 841
    with (HERE / "terms.csv").open("w") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(
            [
                "code",
                "stock",
                "record",
                "sub",
                "original",
                "perShare",
                "method",
                "offer",
                "sha256",
                "amended",
                "amendedHash",
            ]
        )
        w.writerows(out)


if __name__ == "__main__":
    main()
