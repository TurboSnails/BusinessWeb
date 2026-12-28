"""Audit a preselected sample of litigation releases without feeding PDF labels into trades."""

import csv
import gzip
import json
import re
import sys
from hashlib import sha256
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "short-term-drug-2026-12-27"))
# isort: split
import docs317


def sample(rows):
    return [
        r
        for k in "ABCD"
        for r in sorted(
            (r for r in rows if r["kind"] == k),
            key=lambda r: sha256(r["id"].encode()).hexdigest(),
        )[:12]
    ]


def fetch(r):
    info = docs317.fetch(r)
    if "error" in info:
        return info
    s = (docs317.CACHE / (r["id"] + ".txt")).read_text()
    words = [
        "原告",
        "被告",
        "申请人",
        "被申请人",
        "上诉人",
        "和解",
        "调解",
        "判决",
        "撤诉",
        "撤回起诉",
        "诉讼",
        "仲裁",
        "债务",
        "补偿",
        "赔偿",
        "执行",
    ]
    info["mentions"] = [w for w in words if w in s]
    info["term"] = bool(
        re.search(
            {"A": "和解|调解", "B": "撤诉|撤回起诉", "C": "判决", "D": "判决"}[
                r["kind"]
            ],
            s,
        )
    )
    return info


def main(cache):
    docs317.CACHE = cache
    cache.mkdir(exist_ok=True, parents=True)
    with gzip.open(HERE / "events.csv.gz", "rt") as f:
        chosen = sample(list(csv.DictReader(f)))
    assert len(chosen) == 48
    out = [fetch(r) for r in chosen]
    (HERE / "docs.json").write_text(
        json.dumps(out, ensure_ascii=False, indent=2) + "\n"
    )


if __name__ == "__main__":
    main(Path(sys.argv[1]))
