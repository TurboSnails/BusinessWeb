"""Supplement missing or sparse Tencent adjusted-query coverage with raw bond bars."""

import gzip
import json
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from pathlib import Path

import requests

from source314 import ROOT, grab


def one(cache, k, d):
    symbol = ("sh" if k.startswith("11") else "sz") + k
    end = str(date.fromisoformat(d) + timedelta(days=14))
    url = f"https://web.ifzq.gtimg.cn/appstock/app/kline/kline?param={symbol},day,{d},{end},40,"
    try:
        raw, h = grab(url, cache / (symbol + "raw"))
        return [
            h,
            [r[:6] for r in raw["data"][symbol].get("day", []) if d <= r[0] <= end][:3],
        ]
    except (ValueError, requests.RequestException, TypeError, KeyError) as e:
        print(k, str(e)[:58], flush=True)
        return None


def run(cache):
    raw = json.loads(gzip.decompress((ROOT / "checks.json.gz").read_bytes()))
    with ThreadPoolExecutor(2) as pool:
        jobs = {
            k: pool.submit(one, cache, k, item["day"])
            for k, item in raw["issues"].items()
            if len(raw["checks"][k].get("qq", [None, []])[1]) < 2
        }
        out = {k: j.result() for k, j in jobs.items()}
    print(len(out))
    (ROOT / "raw.json.gz").write_bytes(
        gzip.compress(
            json.dumps(out, sort_keys=True, separators=(",", ":")).encode(), mtime=0
        )
    )


if __name__ == "__main__":
    run(Path(sys.argv[1]))
