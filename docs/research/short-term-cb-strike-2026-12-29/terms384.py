"""Recheck offering terms against the original issue register without listing results."""

import csv
import gzip
import json
import re
import unicodedata
from decimal import Decimal
from hashlib import sha256
from pathlib import Path

HERE = Path(__file__).resolve().parent
ARCH = HERE.parent
PREV = ARCH / "short-term-cb-pause-issues-2026-12-29"
RIGHT = ARCH / "short-term-cb-entitlement-2026-12-28"
REGISTER = ARCH / "short-term-allot-2026-12-25/issues.json.gz"
CACHE = Path("/tmp/bw384")
# For 128019 and 128090 use the prospectus summary, not a PDF updated on the day.
REPLACE = {
    "128019": ("2017-11-06", "AN201711051014244568"),
    "128090": ("2019-12-25", "AN201912241372529046"),
    "113031": ("2020-01-09", "AN202001081373719395"),
}


def register():
    with gzip.open(REGISTER) as f:
        rows = json.load(f)["rows"]
    return {
        v["SECURITY_CODE"]: v
        for v in rows
        if "2017-09-08" <= (v["PUBLIC_START_DATE"] or "")[:10] <= "2023-08-01"
        and not v["SECURITY_CODE"].startswith("404")
    }


def amended(key):
    import pymupdf
    import requests

    day, doc = REPLACE[key]
    path = CACHE / (doc + ".pdf")
    url = "https://pdf.dfcfw.com/pdf/H2_" + doc + "_1.pdf"
    if not path.exists():
        r = requests.get(url, timeout=45)
        r.raise_for_status()
        assert r.content.startswith(b"%PDF")
        path.write_bytes(r.content)
    with pymupdf.open(path) as pdf:
        s = "".join(p.get_text() for p in pdf)
    return (
        re.sub(r"[\s,，]", "", unicodedata.normalize("NFKC", s)),
        sha256(path.read_bytes()).hexdigest(),
        day,
        url,
    )


def strike(text):
    amounts = re.findall(
        r"转股价(?:格)?.{0,15}?(\d{1,4}(?:\.\d+)?)】?元",
        text.replace("按四舍五入原则精准到0.01元", ""),
    )
    (value,) = {Decimal(x) for x in amounts}
    return value


def main():
    CACHE.mkdir(exist_ok=True, parents=True)
    paths = {
        p.stem: p
        for root in [354, 356, 374, 375, 383]
        for p in Path("/tmp/bw" + str(root)).glob("*.terms")
    }
    with (RIGHT / "terms.csv").open() as f:
        docs = {v["code"]: v for v in csv.DictReader(f)}
    docs.update(json.loads((PREV / "proof.json").read_text()))
    reg = register()
    assert len(reg) == 765
    rows = []
    for k, v in sorted(reg.items()):
        info = docs[k]
        if k in REPLACE:
            text, h, day, url = amended(k)
        else:
            h = info.get("sha256", info.get("offerHash"))
            day = info["offer"].split("/")[1]
            url = info.get("mirror", "https://static.cninfo.com.cn/" + info["offer"])
            text = paths[h].read_text()
        sub = v["PUBLIC_START_DATE"][:10]
        price = strike(text)
        assert price > 0 and price == Decimal(str(v["INITIAL_TRANSFER_PRICE"])), k
        assert day < sub and info["stock"] == v["CONVERT_STOCK_CODE"]
        rows.append([k, info["stock"], sub, day, price, url, h])
    with (HERE / "terms.csv").open("w", newline="") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(["code", "stock", "sub", "disclosed", "strike", "url", "pdfSHA"])
        w.writerows(rows)
    print(len(rows))


if __name__ == "__main__":
    main()
