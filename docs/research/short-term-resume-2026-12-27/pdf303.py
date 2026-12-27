"""Sample archived notices and check explicit date and resumption references."""

import csv
import gzip
import json
import re
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from hashlib import sha256
from pathlib import Path

from titles303 import HERE

sys.path.insert(0, str(HERE.parent / "short-term-preview-2026-12-27"))
# isort: split
import pdf295

CACHE = Path("/tmp/bw303/pdf")
pdf295.CACHE = CACHE


def sample():
    with gzip.open(HERE / "events.csv.gz", "rt") as f:
        rows = sorted(
            csv.DictReader(f), key=lambda r: sha256(r["id"].encode()).digest()
        )
    out = {}
    for rule in ["STOP", "LAG", "LEAD"]:
        for r in [r for r in rows if r[rule] == "True"][:10]:
            out.setdefault(r["id"], {**r, "rules": []})["rules"].append(rule)
    return list(out.values())


def check(r):
    path = CACHE / (r["id"] + ".txt")
    info = (
        pdf295.doc(r)
        if r["path"].lower().endswith(".pdf")
        else {k: r[k] for k in ["id", "code", "path", "title"]}
    )
    text = path.read_text() if path.exists() else ""
    d = date.fromisoformat(r["resume"])
    day = rf"{d.year}年0?{d.month}月0?{d.day}日"
    info.update(
        rules=r["rules"],
        resume=r["resume"],
        codeHit=r["code"] in text,
        near=bool(re.search(day + r".{0,45}复牌|复牌.{0,45}" + day, text)),
    )
    print(
        r["id"],
        r["resume"],
        info["codeHit"],
        info["near"],
        re.findall(".{0,32}复牌.{0,14}", text)[-2:],
    )
    return info


if __name__ == "__main__":
    CACHE.mkdir(exist_ok=True, parents=True)
    with ThreadPoolExecutor(max_workers=4) as pool:
        out = list(pool.map(check, sample()))
    (HERE / "proof.json").write_text(
        json.dumps(out, ensure_ascii=False, indent=2) + "\n"
    )
