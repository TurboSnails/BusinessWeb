"""Download the fixed sample. Extract text for manual inspection outside the repository."""

import csv
import gzip
import json
import re
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from pathlib import Path

import pymupdf
import requests

HERE = Path(__file__).resolve().parent
CACHE = Path("/tmp/bw310/pdf")


def sample(rows):
    return [
        r
        for k in "BR"
        for r in sorted(
            (r for r in rows if r["kind"] == k),
            key=lambda r: sha256(r["id"].encode()).hexdigest(),
        )[:15]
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
        rows = sample(list(csv.DictReader(f)))
    with ThreadPoolExecutor(5) as pool:
        z = list(pool.map(fetch, rows))
    (HERE / "docs.json").write_text(json.dumps(z, indent=1, ensure_ascii=False) + "\n")
    print(len(z), sum(bool(r.get("codeFound")) for r in z))
