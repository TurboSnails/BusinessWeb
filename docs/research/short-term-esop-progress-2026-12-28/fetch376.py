"""Cache original public progress notices. The trading run never downloads data."""

import csv
import gzip
import hashlib
import http.client
import json
import re
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.request import Request, urlopen

HERE = Path(__file__).resolve().parent
CACHE = Path("/tmp/bw376/pdf")
INDEX = HERE / "notices.csv.gz"


def freeze():
    import pandas as pd

    source = HERE.parents[2] / "research-py/factor-data/cn/esop_ann.parquet"
    a = pd.read_parquet(
        source,
        filters=[
            ("ann_date", ">=", pd.Timestamp("2015-01-01")),
            ("ann_date", "<", pd.Timestamp("2023-08-01")),
            ("kind", "=", "progress"),
        ],
    )
    a = a.sort_values(["ann_date", "code", "ann_id"])[
        ["code", "ann_date", "ann_id", "title", "pdf_url"]
    ]
    assert len(a) == a.ann_id.nunique() == 2193
    a.pdf_url = a.pdf_url.str.replace("http://", "https://", regex=False)
    INDEX.write_bytes(gzip.compress(a.to_csv(index=False).encode(), mtime=0))


def get(row):
    uid = row["ann_id"]
    url = row["pdf_url"]
    assert re.fullmatch(
        r"https://static.cninfo.com.cn/finalpage/[0-9-]+/" + uid + r"\.[Pp][Dd][Ff]",
        url,
    )
    p = CACHE / (uid + ".pdf")
    if not p.exists():
        try:
            time.sleep(0.45)
            with urlopen(
                Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=20
            ) as r:
                raw = r.read()
            if not raw.startswith(b"%PDF") or b"%%EOF" not in raw[-2048:]:
                raise ValueError("incomplete PDF")
            p.write_bytes(raw)
        except (OSError, ValueError, http.client.HTTPException) as e:
            print(uid, str(e)[:96], flush=True)
            return None
    return hashlib.sha256(p.read_bytes()).hexdigest()


def notices():
    with gzip.open(INDEX, "rt") as f:
        return list(csv.DictReader(f))


if __name__ == "__main__":
    if "--freeze" in sys.argv:
        freeze()
    CACHE.mkdir(exist_ok=True, parents=True)
    rows = notices()
    with ThreadPoolExecutor(4) as pool:
        hashes = {}
        for i, (r, sha) in enumerate(zip(rows, pool.map(get, rows)), 1):
            hashes[r["ann_id"]] = sha
            if i % 100 == 0:
                print("checked", i, flush=True)
    print(len(hashes), sum(h is not None for h in hashes.values()))
    (CACHE.parent / "hashes.json").write_text(json.dumps(hashes))
