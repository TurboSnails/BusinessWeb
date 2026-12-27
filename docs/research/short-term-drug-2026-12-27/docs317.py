"""Download the fixed sample. Extract text for manual inspection outside the repository."""

import csv
import gzip
import json
import re
import unicodedata
from hashlib import sha256
from pathlib import Path

import pymupdf
import requests

HERE = Path(__file__).resolve().parent
CACHE = Path("/tmp/bw317/pdf")


def sample(rows):
    return [
        r
        for k in "REC"
        for r in sorted(
            (r for r in rows if r["kind"] == k),
            key=lambda r: sha256(r["id"].encode()).hexdigest(),
        )[:12]
    ]


def fetch(r):
    path = CACHE / r["id"]
    for _ in range(3):
        if path.exists():
            break
        try:
            raw = requests.get(
                "https://static.cninfo.com.cn/" + r["path"], timeout=15
            ).content
            if raw.startswith(b"%PDF"):
                path.write_bytes(raw)
        except requests.RequestException:
            pass
    out = {k: r[k] for k in ["id", "kind", "code", "path", "title", "date"]}
    if not path.exists():
        return dict(out, error="missing")
    with pymupdf.open(stream=path.read_bytes(), filetype="pdf") as pdf:
        text = "".join(p.get_text() for p in pdf)
    s = re.sub(r"\s", "", unicodedata.normalize("NFKC", text))
    path.with_suffix(".txt").write_text(s)
    return dict(
        out,
        sha256=sha256(path.read_bytes()).hexdigest(),
        codeFound=r["code"] in s,
        length=len(s),
    )


if __name__ == "__main__":
    CACHE.mkdir(exist_ok=True, parents=True)
    with gzip.open(HERE / "events.csv.gz", "rt") as f:
        rows = list(csv.DictReader(f))
    top = [r for r in rows if r["id"] in ["1207240898", "1207246236"]]
    assert len(top) == 2
    results = []
    selected = sample(rows)
    for row in selected + [r for r in top if r not in selected]:
        info = fetch(row)
        text = (CACHE / (row["id"] + ".txt")).read_text()
        first = {
            "R": ["药品注册证书", "药品注册批件"],
            "E": ["一致性评价"],
            "C": ["临床试验批准"],
        }[row["kind"]]
        info["matched"] = any(word in text for word in first)
        info["sample"] = row in selected
        info["outlier"] = row in top
        print(
            row["kind"],
            row["id"],
            info["matched"],
            next(
                (
                    text[max(0, i - 11) : i + 15]
                    for k in first
                    if (i := text.find(k)) >= 0
                ),
                "",
            ),
        )
        results.append(info)
    (HERE / "docs.json").write_text(
        json.dumps(results, indent=1, ensure_ascii=False) + "\n"
    )
