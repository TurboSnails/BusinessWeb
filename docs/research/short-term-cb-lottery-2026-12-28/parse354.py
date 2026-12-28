"""Extract allotment ranges, draw suffixes and announced counts. No quote data."""

import hashlib
import logging
import re
import sys
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from fetch354 import CACHE, HERE, SALE, f, read, write
from pypdf import PdfReader

logging.disable(logging.WARNING)


def text(p):
    path = p["path"]
    old = Path("/tmp/bw314/rates") / path.split("/")[-1]
    if old.exists():
        file = old
    else:
        file = f.f.load(f.f.PDF + path)
    digest = hashlib.sha256(file.read_bytes()).hexdigest()
    if "sha256" in p:
        assert p["sha256"] == digest
    dest = CACHE / (digest + ".txt")
    if not dest.exists():
        s = "\n".join(page.extract_text() for page in PdfReader(file).pages[:10])
        dest.write_text(unicodedata.normalize("NFKC", s))
    return digest, dest.read_text()


def span(p):
    h, s = text(p)
    s = re.sub(r"[\s,，]", "", s)
    ranges = re.findall(r"(?=(\d{12})\D{1,10}(\d{12}))", s)
    counts = re.findall(r"配号(?:总数|总量|数量)(?:为|是|共计|共|:)?(\d+)", s)
    pairs = [(int(a), int(b)) for a, b in ranges if str(int(b) - int(a) + 1) in counts]
    if not pairs:
        i = s.rfind("配号")
        print("range", p["path"], s[i - 45 : i + 92], flush=True)
        return None
    assert len(set(pairs)) == 1
    return {"first": pairs[0][0], "last": pairs[0][1], "path": p["path"], "sha256": h}


def run(mode):
    f.f.CACHE = CACHE
    CACHE.mkdir(exist_ok=True)
    if mode == "rates":
        notices = read(SALE / "notices.json.gz")
        with ThreadPoolExecutor(3) as pool:
            out = dict(zip(notices, pool.map(span, notices.values()), strict=True))
        print("ranges", len(out), sum(bool(v) for v in out.values()))
        write(CACHE / "ranges.gz", out)


WIDTH = {
    s: i
    for i, s in enumerate(
        [
            "零",
            "一",
            "二",
            "三",
            "四",
            "五",
            "六",
            "七",
            "八",
            "九",
            "十",
            "十一",
            "十二",
        ]
    )
}


def draw(item):
    h, s = text(item)
    s = re.sub(r"(?m)^\s*\d{1,2}\s*$", "", s)
    s = re.sub(r"\s+", "", s)
    nums = re.findall(r"中签(?:号码?|结果)(?:共有|共计|为|共|总数为)([0-9,]+)个", s)
    pieces = re.split(r"末[“\"]?([一二三四五六七八九十\d]+)[”\"]?位数?", s)
    suffix = []
    for n, part in zip(pieces[1::2], pieces[2::2], strict=True):
        length = int(n) if n.isdigit() else WIDTH[n]
        part = re.split("凡|参与|中签号码|以上|上述|特此|注:", part)[0]
        for digits in re.findall(r"\d{4,}", part):
            if len(digits) % length == 0:
                suffix.extend(
                    digits[i : i + length] for i in range(0, len(digits), length)
                )
    return {
        "draw": item["path"],
        "drawHash": h,
        "wins": int(nums[-1].replace(",", "")) if nums else 0,
        "suffix": suffix,
    }


def count(first, last, s):
    v = int(s)
    return (last - v) // (10 ** len(s)) - (first - 1 - v) // (10 ** len(s))


def join():
    f.f.CACHE = CACHE
    a = read(CACHE / "ranges.gz")
    notes = read(SALE / "notices.json.gz")
    b = read(HERE / "titles.json.gz") + read(HERE / "numbers.json.gz")
    draws = {
        r["codes"][0]: r
        for r in b
        if r["codes"] and r["id"] not in ("1217207368", "1217216406")
    }
    assert set(draws) == set(a) and len(draws) == sum(bool(v["codes"]) for v in b) - 2
    bad = 0
    for k, p in a.items():
        if k == "113666":
            h, s = text(notes[k])
            assert "100000000000-10120074273" in re.sub(r"[\s,]", "", s)
            p = {
                "first": 100000000000,
                "last": 110120074273,
                "path": notes[k]["path"],
                "sha256": h,
            }
            a[k] = p
        p.update(draw(draws[k]))
        n = sum(count(p["first"], p["last"], s) for s in p["suffix"])
        if not n or n != p["wins"]:
            if k == "127067" and n == 442654 and p["wins"] == 454656:
                p["excluded"] = (
                    "Seven digits under a six-digit heading, before main period"
                )
                del p["suffix"]
                continue
            print(k, p["draw"], n, p["wins"], p["suffix"][:2], flush=True)
            bad += 1
    print("unresolved", bad)
    write(CACHE / "review.gz", a)
    if not bad:
        write(HERE / "draws.json.gz", a)


if __name__ == "__main__":
    if sys.argv[1] == "rates":
        run("rates")
    else:
        join()
