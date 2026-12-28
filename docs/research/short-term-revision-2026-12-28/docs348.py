"""Fetch and hash revision disclosures; retain only extracted data, not the PDFs."""

import gzip
import hashlib
import json
import re
import sys
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path

HERE = Path(__file__).resolve().parent

import threading
import time

import requests

local = threading.local()


def download(row):
    dest = CACHE / row["id"]
    if dest.exists():
        return dest
    if not hasattr(local, "session"):
        local.session = requests.Session()
        local.session.headers.update({"User-Agent": "Mozilla/5.0"})
    for delay in (0.45, 3, 10):
        time.sleep(delay)
        try:
            r = local.session.get(
                "https://static.cninfo.com.cn/" + row["path"].strip(), timeout=18
            )
            if r.content.startswith(b"%PDF"):
                dest.write_bytes(r.content)
                return dest
            if r.status_code in (403, 404, 410):
                break
        except requests.RequestException:
            pass
    return dest


def clean(s):
    return re.sub(r"[\s《》]", "", unicodedata.normalize("NFKC", s))


def allowed(code, title):
    s = clean(title)
    return bool(
        re.fullmatch(r"(00|30|60|68)[0-9]{4}", code)
        and "业绩预告修正" in s
        and "公告" in s
        and not re.search(
            "致歉|更正|补充|说明|监管|风险提示|处罚|回复|独立|问询|修订|意见|关于.*的公告.*公告|提示性|会计师|承诺|核查|快报|董事会决议|律师",
            s,
        )
    )


def titles():
    pages = json.loads(gzip.decompress((HERE / "revision.json.gz").read_bytes()))
    docs = {}
    counts = {}
    for p in pages:
        _n, ids = counts.setdefault(p["a"][:4], (p["count"], set()))
        for r in p["rows"]:
            ids.add(r["id"])
            if r["id"] in docs:
                assert docs[r["id"]] == r
            docs[r["id"]] = r
    use = []
    for r in docs.values():
        if not allowed(r["code"], r["title"]):
            continue
        day = max(
            r["stamp"][:10], date.fromisoformat(r["path"].split("/")[1]).isoformat()
        )
        if day <= "2023-07-31":
            use.append(r | {"date": day})
    return sorted(use, key=lambda x: x["id"], reverse=True), {
        "counts": {k: [n, len(ids)] for k, (n, ids) in counts.items()},
        "unique": len(docs),
    }


def text(row, path):
    import pymupdf

    if not path.exists():
        return {}
    data = path.read_bytes()
    try:
        with pymupdf.open(stream=data, filetype="pdf") as doc:
            raw = "\n".join(page.get_text() for page in doc)
    except (ValueError, RuntimeError):
        return {}
    path.with_suffix(".txt").write_text(raw)
    return {"length": len(clean(raw)), "sha256": hashlib.sha256(data).hexdigest()}


def fetch(cache):
    global CACHE
    CACHE = cache
    cache.mkdir(parents=True, exist_ok=True)
    rows, stats = titles()
    print(len(rows), stats, flush=True)
    with ThreadPoolExecutor(6) as pool:
        for i, (r, p) in enumerate(zip(rows, pool.map(download, rows), strict=True)):
            r.update(text(r, p))
            if i % 100 == 0:
                print(i, flush=True)
    (HERE / "docs.json.gz").write_bytes(
        gzip.compress(
            json.dumps(rows, ensure_ascii=False, separators=(",", ":")).encode(),
            mtime=0,
        )
    )


if __name__ == "__main__":
    fetch(Path(sys.argv[1]))
