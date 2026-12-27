"""Download the fixed sample and the prior disclosures for a local text review."""

import csv
import gzip
import hashlib
import json
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pymupdf

HERE = Path(__file__).resolve().parent


def get(pair):
    news, path = pair
    assert path.startswith("/listedco/") and news.isdigit()
    url = "https://www1.hkexnews.hk" + path
    pdf = CACHE / (news + ".pdf")
    try:
        if not pdf.exists():
            raw = subprocess.check_output(
                [
                    "curl",
                    "-A",
                    "Mozilla/5.0",
                    "--compressed",
                    "-fsSL",
                    "--retry",
                    "2",
                    "--max-time",
                    "30",
                    url,
                ]
            )
            assert raw.startswith(b"%PDF")
            pdf.write_bytes(raw)
        with pymupdf.open(pdf) as doc:
            text = " ".join(" ".join(p.get_text() for p in doc).split())
        pdf.with_suffix(".txt").write_text(text)
        return [news, url, hashlib.sha256(pdf.read_bytes()).hexdigest()]
    except (
        OSError,
        ValueError,
        RuntimeError,
        subprocess.CalledProcessError,
        AssertionError,
    ) as exc:
        print(news, exc)
        return [news, url, ""]


if __name__ == "__main__":
    CACHE = Path(sys.argv[1])
    CACHE.mkdir(parents=True, exist_ok=True)
    docs = json.loads(gzip.decompress((HERE / "alerts.json.gz").read_bytes()))
    paths = {str(i): p for b in docs for _, _, i, p, _ in b["rows"]}
    with (HERE / "sample.csv").open() as f:
        ids = [r["news"] for r in csv.DictReader(f)]
    with (HERE / "prior.csv").open() as f:
        ids.extend(r["lastNews"] for r in csv.DictReader(f) if r["lastNews"])
    with ThreadPoolExecutor(3) as p, (HERE / "documents.csv").open("w") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(["news", "url", "sha256"])
        w.writerows(p.map(get, [(i, paths[i]) for i in dict.fromkeys(ids)]))
