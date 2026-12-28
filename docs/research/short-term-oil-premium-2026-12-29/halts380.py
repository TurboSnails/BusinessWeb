"""Index halt notices. Store source hashes and tags only."""

import gzip
import hashlib
import json
import re
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor

import pymupdf
from fetch380 import HERE, lib

TMP = lib.TMP
get = lib.get

MANIFEST = HERE / "halts.json"
SOURCES = json.loads(MANIFEST.read_text()) if MANIFEST.exists() else {}


def inspect_once(item):
    c, d, aid = item
    url = (
        "https://np-cnotice-fund.eastmoney.com/api/content/ann?client_source=web_fund&show_all=1&art_code="
        + aid
    )
    body = ""
    if (
        aid
        in {
            "AN202005081379437016",
            "AN202005071379376047",
            "AN202005061379308919",
            "AN202004301379092815",
        }
        or SOURCES.get(aid, {}).get("url") == url
        or (
            aid not in SOURCES
            and (TMP / hashlib.sha256(url.encode()).hexdigest()).exists()
        )
    ):
        text, meta = get(url)
        body = json.loads(text)["data"]["notice_content"] or ""
    if not body:
        url = f"https://pdf.dfcfw.com/pdf/H2_{aid}_1.pdf"
        target = TMP / (aid + ".pdf")
        if not target.exists():
            time.sleep(0.65)
            pdf = subprocess.check_output(
                [
                    "curl",
                    "-fsSL",
                    "--retry",
                    "2",
                    "--retry-all-errors",
                    "--max-time",
                    "18",
                    url,
                ]
            )
            assert pdf.startswith(b"%PDF")
            target.write_bytes(pdf)
        meta = {"url": url, "sha256": hashlib.sha256(target.read_bytes()).hexdigest()}
        with pymupdf.open(target) as source:
            body = "".join(page.get_text() for page in source)
    body = re.sub(r"\s+", "", body)
    tag = "check"
    if re.search("10[:：]30|10时30", body):
        tag = "morning"
    # A possible afternoon halt subject to a later announcement does not close the session.
    if re.search("至(当日|该日)?(收市|收盘)(?!的措施)", body):
        tag = "to_close"
    print(
        c, d, aid, tag, re.findall(".{0,13}(?:停牌|复牌).{0,34}", body)[:4], flush=True
    )
    return aid, {"day": d, "code": c, "tag": tag, **meta}


if __name__ == "__main__":
    TMP.mkdir(exist_ok=True, parents=True)
    data = json.loads(gzip.decompress((HERE / "evidence.json.gz").read_bytes()))
    items = [
        (c, d, aid)
        for c, rows in data.items()
        for d, title, aid in rows["notices"]
        if ("停牌" in title or "复牌" in title) and "估值" not in title
    ]
    with ThreadPoolExecutor(3) as pool:
        out = dict(pool.map(inspect_once, items))
    assert len(items) == len(out) and all(v["tag"] != "check" for v in out.values())
    (HERE / "halts.json").write_text(json.dumps(out, indent=2) + "\n")
