"""Archive deterministic document checks without using the PDF labels as signals."""

import hashlib
import logging
import re
import time
from concurrent.futures import ThreadPoolExecutor

from fetch228 import CACHE, HERE, f, write
from source228 import clean, sample, source

logging.getLogger("pypdf").setLevel(logging.ERROR)


def get(r):
    from pypdf import PdfReader

    file = CACHE / (r["id"] + ".txt")
    if file.exists():
        return
    assert re.fullmatch(r"finalpage/[0-9-]+/[0-9]+\.PDF", r["path"], re.IGNORECASE)
    time.sleep(0.9)
    p = f.load(f.PDF + r["path"])
    pdf = PdfReader(p)
    text = "\n".join(a.extract_text() for a in pdf.pages[:10])
    file.write_text(clean(text))


def check(r):
    path = CACHE / r["path"].split("/")[-1].lower()
    txt = CACHE / (r["id"] + ".txt")
    t = txt.read_text() if txt.exists() else ""
    return {
        "id": r["id"],
        "code": r["code"],
        "date": r["date"],
        "group": r["group"],
        "path": r["path"],
        "sha256": hashlib.sha256(path.read_bytes()).hexdigest()
        if path.exists()
        else "",
        "chars": len(t),
        "mentions_stop": bool(re.search("提前终止", t)),
        "mentions_complete": bool(re.search("提前实施完毕|提前完成", t)),
        "mentions_no_sale": bool(re.search("未.{0,10}减持|没有减持|未实施", t)),
        "mentions_block": "大宗交易" in t,
        "mentions_auction": "集中竞价" in t,
    }


def main():
    targets = {r["id"]: r for r in source()[0] if sample(r)}
    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(get, targets.values()))
    write(HERE / "documents.json.gz", [check(r) for k, r in sorted(targets.items())])


if __name__ == "__main__":
    main()
