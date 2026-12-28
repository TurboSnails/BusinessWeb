"""Fetch secondary daily bars at a moderate rate. Reuses the L-314 and L-354 snapshots."""

import csv
import hashlib
import json
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import requests

HERE = Path(__file__).resolve().parent
PRIOR = HERE.with_name("short-term-cb-lottery-2026-12-28")
SALE = HERE.with_name("short-term-cb-sale-2026-12-27")
URL = "https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?symbol={}&scale=240&ma=no&datalen=1250"


def issues():
    with (PRIOR / "issues.csv").open() as f:
        return list(csv.DictReader(f))


def symbol(row):
    return row["market"].lower() + row["code"]


def fetch(cache):
    cache.mkdir(parents=True, exist_ok=True)

    def task(row):
        ticker = symbol(row)
        path = cache / ticker
        if path.exists():
            return
        for i in range(3):
            try:
                time.sleep(1.6 + 4 * i)
                res = requests.get(URL.format(ticker), timeout=18)
                res.raise_for_status()
                assert isinstance(res.json(), list) and len(res.json()) >= 2
                path.write_bytes(res.content)
                print(time.strftime("%H:%M:%S"), ticker, len(res.content), flush=True)
                return
            except (AssertionError, ValueError, requests.RequestException) as e:
                print(ticker, i, str(e)[:80], flush=True)

    with ThreadPoolExecutor(2) as pool:
        list(pool.map(task, issues()))


def save(cache):
    out = {}
    for row in issues():
        ticker = symbol(row)
        p = cache / ticker
        if not p.exists():
            continue
        data = p.read_bytes()
        days = [r for r in json.loads(data) if r["day"] >= row["listing"]][:2]
        out[row["code"]] = {
            "url": URL.format(ticker),
            "sha256": hashlib.sha256(data).hexdigest(),
            "days": days,
        }
    (HERE / "daily.json").write_text(json.dumps(out, indent=2, sort_keys=True) + "\n")
    print("saved", len(out), flush=True)


if __name__ == "__main__":
    cache = Path(sys.argv[1])
    fetch(cache)
    save(cache)
