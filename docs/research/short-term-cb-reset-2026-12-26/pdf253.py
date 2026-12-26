"""Read the public notices, keeping only fingerprints and reset terms in git."""

import re
import sys
from concurrent.futures import ThreadPoolExecutor

from fetch253 import CACHE, HERE, f

sys.path.insert(0, str(HERE.parent / "short-term-cb-rating-2026-12-26"))
import pdf248

pdf248.CACHE = f.CACHE = CACHE


def candidate(t):
    return (
        "向下修正" in t
        and "转股" in t
        and "公告" in t
        and not re.search(
            "不|建议|提议|提请|拟向|可能|预计|提示|触发|议案|核查|意见|补充|更正|修订|受托管理|可交换|决定暂缓",
            t,
        )
    )


def candidates():
    rows = {}
    for part in f.read(HERE / "search0.json.gz"):
        for v in part["rows"]:
            if candidate(v["title"]) and re.fullmatch(
                r"finalpage/[0-9-]+/\d+\.pdf", v["path"], re.IGNORECASE
            ):
                rows[v["id"]] = v
    return sorted(rows.values(), key=lambda v: v["id"])


def extract(data):
    import pymupdf

    f.CACHE = CACHE
    with ThreadPoolExecutor(4) as pool:
        for v, p in zip(data, pool.map(pdf248.get, data), strict=True):
            if p:
                with pymupdf.open(p) as doc:
                    text = "".join(doc[i].get_text() for i in range(min(len(doc), 5)))
                    (CACHE / (v["id"] + ".txt")).write_text(re.sub(r"\s+", "", text))


if __name__ == "__main__":
    extract(candidates())
