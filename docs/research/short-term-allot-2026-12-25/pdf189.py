"""Verify a deterministic sample of original CNINFO issue terms from public PDFs."""

import logging

from pypdf import PdfReader

from fetch189 import (
    CACHE,
    HERE,
    chosen,
    datetime,
    gzip,
    json,
    re,
    subprocess,
    time,
    timedelta,
)

logging.disable(logging.WARNING)


def sample():
    x = json.loads(gzip.decompress((HERE / "issues.json.gz").read_bytes()))["rows"]
    return [
        r
        for r in x
        if not r["SECURITY_CODE"].startswith("404") and chosen(r["SECURITY_START_DATE"][:10])
    ]


def match(rows):
    matched = {}
    for e in sample():
        code = e["CONVERT_STOCK_CODE"]
        d = e["SECURITY_START_DATE"][:10]
        lo = (datetime.fromisoformat(d) - timedelta(days=5)).date().isoformat()
        cand = [
            r
            for r in rows
            if r["code"] == code
            and lo <= r["date"] <= d
            and re.search("(?:债券|可转债)之?发行公告", r["title"])
        ]
        if cand:
            matched[e["SECURITY_CODE"]] = min(cand, key=lambda x: (x["date"], x["id"]))
    return matched


def extract(r):
    assert re.fullmatch("finalpage/[0-9-]+/[0-9]+.PDF", r["path"], re.I)
    file = CACHE / (r["id"] + ".pdf")
    text = file.with_suffix(".txt")
    if not text.exists():
        if not file.exists():
            time.sleep(1.2)
            b = subprocess.check_output(
                [
                    "curl",
                    "--retry",
                    "1",
                    "-fsSL",
                    "--max-time",
                    "24",
                    "-A",
                    "Mozilla/5.0",
                    "https://static.cninfo.com.cn/" + r["path"],
                ]
            )
            assert b.startswith(b"%PDF")
            file.write_bytes(b)
        doc = PdfReader(file)
        text.write_text("".join(p.extract_text() for p in doc.pages[:8]))
    return re.sub(r"\s+|,|，", "", text.read_text())


def run():
    found = match(json.loads(gzip.decompress((HERE / "titles.json.gz").read_bytes()))["rows"])
    for k, r in found.items():
        print(k, r["id"], len(extract(r)), flush=True)


if __name__ == "__main__":
    run()
