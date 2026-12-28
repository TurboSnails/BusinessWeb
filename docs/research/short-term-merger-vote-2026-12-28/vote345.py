"""Classify a CSRC merger committee decision in the company's first disclosure."""

import gzip
import hashlib
import json
import re
import sys
import unicodedata
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path

from fetch345 import KEYS

HERE = Path(__file__).resolve().parent


def clean(s):
    return re.sub(r"[\s《》]", "", unicodedata.normalize("NFKC", s))


def allowed(code, title):
    s = clean(title)
    return bool(
        re.fullmatch("(00|30|60|68)[0-9]{4}", code)
        and re.search("并购重组(审核)?委", s)
        and re.search("通过|结果|复牌", s)
        and "公告" in s
        and not re.search(
            "前次|回复|落实|意见|更正|说明|预案|核查|复核|上会|未获通过后|未获通过的原因|后续|继续推进|终止|补充|修订|取消|延期|再次提交|暂缓|进展",
            s,
        )
    )


def vote(title, body):
    title = clean(title)
    text = clean(body)
    if not re.search("中国证监会|中国证券监督管理委员会", text) or re.search(
        "(?:深圳|上海)证券交易所(?:上市公司)?并购重组", title
    ):
        return "venue"
    tags = []
    if re.search("未获|未能.*通过|未通过|否决|不予通过", title) or re.search(
        "未获(?:得)?(?:审核|审议|核准)?通过|未通过(?:审核|审议)|审核未通过|未予通过|不予通过",
        text,
    ):
        tags.append("F")
    if re.search("无条件(?:审核)?通过", text):
        tags.append("U")
    if re.search("有条件(?:审核)?通过", text):
        tags.append("C")
    if len(tags) > 1:
        return "conflict"
    if tags:
        return tags[0]
    if "通过" in title and "未" not in title and "通过" in text:
        return "G"
    return "unknown"


def titles():
    counts, docs = {}, {}
    for name in KEYS:
        years = {}
        for page in json.loads(
            gzip.decompress((HERE / (name + ".json.gz")).read_bytes())
        ):
            _, ids = years.setdefault(page["a"][:4], (page["count"], set()))
            for r in page["rows"]:
                ids.add(r["id"])
                if r["id"] in docs:
                    assert docs[r["id"]]["path"] == r["path"]
                else:
                    docs[r["id"]] = r
        counts[name] = {y: [n, len(ids)] for y, (n, ids) in years.items()}
    out = []
    for r in docs.values():
        d = max(
            r["stamp"][:10], date.fromisoformat(r["path"].split("/")[1]).isoformat()
        )
        if d < "2023-02-17" and allowed(r["code"], r["title"]):
            out.append({**r, "date": d})
    return sorted(out, key=lambda r: r["id"]), {"counts": counts, "unique": len(docs)}


def download(row):
    import time

    import requests

    path = CACHE / row["id"]
    if not path.exists():
        for seconds in (0.3, 2, 6):
            time.sleep(seconds)
            try:
                r = requests.get(
                    "https://static.cninfo.com.cn/" + row["path"], timeout=15
                )
                if r.content.startswith(b"%PDF"):
                    path.write_bytes(r.content)
                    break
            except requests.RequestException:
                pass
    return path


def classify(row, path):
    import pymupdf

    if not path.exists():
        return {"kind": "missing"}
    try:
        with pymupdf.open(stream=path.read_bytes(), filetype="pdf") as doc:
            text = clean("".join(p.get_text() for p in doc))
    except (RuntimeError, ValueError):
        return {"kind": "error"}
    path.with_suffix(".txt").write_text(text)
    return {
        "kind": vote(row["title"], text) if row["code"] in text else "code",
        "length": len(text),
        "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
    }


def archive():
    rows, stats = titles()
    print(len(rows), stats, flush=True)
    with ThreadPoolExecutor(4) as pool:
        for i, (r, p) in enumerate(zip(rows, pool.map(download, rows), strict=True)):
            r.update(classify(r, p))
            if i % 100 == 0:
                print(i, flush=True)
    print(Counter(r["kind"] for r in rows))
    (HERE / "docs.json.gz").write_bytes(
        gzip.compress(
            json.dumps(rows, ensure_ascii=False, separators=(",", ":")).encode(),
            mtime=0,
        )
    )


if __name__ == "__main__":
    CACHE = Path(sys.argv[1])
    CACHE.mkdir(parents=True, exist_ok=True)
    archive()
