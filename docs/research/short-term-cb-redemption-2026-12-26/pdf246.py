"""Retrieve public CNINFO originals, retain only metadata and extracted fields in repo."""

import logging
import re
import time
from concurrent.futures import ThreadPoolExecutor

from fetch246 import CACHE, HERE, f

logging.getLogger("pypdf").setLevel(logging.ERROR)


def sources():
    out = {}
    for file in sorted(HERE.glob("search*.json.gz")):
        for segment in f.read(file):
            for v in segment["rows"]:
                title = v["title"]
                if not re.match("^(00|30|60|68)\\d{4}$", v["stock"]):
                    continue
                if not re.search("转债|可转|转换公司|转[0-9]|[0-9]转", title):
                    continue
                if not re.fullmatch(
                    "finalpage/[0-9-]+/[0-9]+[.]pdf", v["path"], re.IGNORECASE
                ):
                    continue
                if not re.search("赎回", title) or re.search(
                    "不提前|不行使|不赎回|到期|核查意见|法律意见|财务顾问", title
                ):
                    continue
                out[v["id"]] = {
                    **v,
                    "date": max(v["stamp"][:10], v["path"].split("/")[1]),
                    "result": bool(re.search("赎回结果", title)),
                }
    return sorted(out.values(), key=lambda v: (v["date"], v["id"]))


def get(v):
    from pypdf import PdfReader
    from pypdf.errors import PyPdfError

    file = CACHE / (v["id"] + ".txt")
    if file.exists():
        return
    try:
        time.sleep(0.55)
        p = f.load(f.PDF + v["path"])
        doc = PdfReader(p)
        raw = "".join(page.extract_text() for page in doc.pages[:12])
        file.write_text(re.sub(r"\s+", "", raw))
    except (PyPdfError, ValueError, OSError, KeyError) as ex:
        print(v["id"], str(ex), flush=True)


if __name__ == "__main__":
    data = sources()
    print(len(data), sum(r["result"] for r in data), flush=True)
    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(get, data))
