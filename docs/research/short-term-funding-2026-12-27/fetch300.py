"""Fetch checksummed, public monthly bars and keep the windows used for execution."""

import concurrent.futures as cf
import csv
import gzip
import hashlib
import io
import json
import time
import zipfile
from pathlib import Path

import pandas as pd
import requests

HERE = Path(__file__).resolve().parent
CACHE = Path("/tmp/bw300/months")
ROOT = "https://data.binance.vision/data/"
TYPES = {
    "spot": "spot/monthly/klines",
    "perp": "futures/um/monthly/klines",
    "mark": "futures/um/monthly/markPriceKlines",
    "rate": "futures/um/monthly/fundingRate",
}
COINS = ("BTC", "ETH")


def fetch(task):
    c, m, k = task
    sym = c + "USDT"
    interval = "1h" if k == "mark" else "5m"
    url = (
        ROOT
        + TYPES[k]
        + "/"
        + sym
        + "/"
        + (f"{sym}-fundingRate-" if k == "rate" else f"{interval}/{sym}-{interval}-")
        + m
        + ".zip"
    )
    dest = CACHE / f"{c}-{m}-{k}.zip"
    for attempt in range(4):
        try:
            if not dest.exists():
                r = requests.get(url, timeout=28)
                r.raise_for_status()
                check = requests.get(url + ".CHECKSUM", timeout=20)
                check.raise_for_status()
                assert check.text.split()[0] == hashlib.sha256(r.content).hexdigest()
                dest.write_bytes(r.content)
                dest.with_suffix(".sha").write_text(check.text.split()[0])
            raw = dest.read_bytes()
            sha = hashlib.sha256(raw).hexdigest()
            assert sha == dest.with_suffix(".sha").read_text()
            return {"coin": c, "month": m, "kind": k, "url": url, "sha": sha}
        except (requests.RequestException, AssertionError, IndexError) as exc:
            if attempt == 3:
                print(task, exc, flush=True)
                return None
            time.sleep(1 + attempt)


def extract(item, writer):
    c, m, k = (item[b] for b in ["coin", "month", "kind"])
    with zipfile.ZipFile(CACHE / f"{c}-{m}-{k}.zip") as z:
        assert len(z.namelist()) == 1
        lines = csv.reader(
            io.TextIOWrapper(z.open(z.namelist()[0]), encoding="utf-8-sig")
        )
        n = 0
        for row in lines:
            if not row or not row[0].isdigit():
                continue
            n += 1
            ms = int(row[0])
            if ms > 10**14:
                assert ms % 1000 == 0
                ms //= 1000
            if k == "rate" or k == "mark":
                writer.writerow([c, k, ms, *row[1:3]])
            elif ms % 86400000 in (17 * 3600000, 18 * 3600000):
                writer.writerow([c, k, ms, row[5], row[7]])
        item["rows"] = n


def main():
    CACHE.mkdir(parents=True, exist_ok=True)
    tasks = [
        (c, str(m), k)
        for c in COINS
        for m in pd.period_range("2020-03", "2026-11", freq="M")
        for k in TYPES
    ]
    with cf.ThreadPoolExecutor(7) as pool:
        items = list(pool.map(fetch, tasks))
    assert all(items), sum(x is None for x in items)
    buf = io.StringIO()
    writer = csv.writer(buf, lineterminator="\n")
    for item in items:
        extract(item, writer)
    (HERE / "bars.csv.gz").write_bytes(gzip.compress(buf.getvalue().encode(), mtime=0))
    (HERE / "sources.json").write_text(json.dumps(items, indent=2) + "\n")
    print("complete", len(items))


if __name__ == "__main__":
    main()
