"""Download OKX public monthly market archives and hourly mark candles."""

import hashlib
import io
import json
import sys
import time
import zipfile
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from pathlib import Path

import pandas as pd
import requests

HERE = Path(__file__).resolve().parent
DAYS = pd.date_range("2022-03-01", "2026-11-30")
COINS = ["BTC", "ETH"]
API = "https://www.okx.com/api/v5/"


def tasks():
    for day in pd.date_range("2024-04-18", "2024-04-22"):
        stop = day.value // 10**6 + 65100000
        yield (
            f"verify-{stop}.json",
            API
            + f"market/history-candles?instId=ETH-USDT-SWAP&bar=1m&after={stop}&limit=65",
        )
    for name in [
        "allswap-fundingrates-2026-12-01.zip",
        *[
            c + "-USDT" + k + "-candlesticks-2026-12-01.zip"
            for c in COINS
            for k in ("", "-SWAP")
        ],
    ]:
        folder = "swaprates" if "funding" in name else "candlesticks"
        yield (
            name,
            f"https://static.okx.com/cdn/okex/traderecords/{folder}/daily/20261201/{name}?v=1001",
        )
    for c in COINS:
        symbol = c + "-USDT-SWAP"
        yield (
            c + "-spec.json",
            API + "public/instruments?instType=SWAP&instId=" + symbol,
        )
        yield (
            c + "-recent.json",
            API + "public/funding-rate-history?instId=" + symbol + "&limit=400",
        )
        for t in pd.date_range(DAYS[0], DAYS[-1], freq="MS"):
            for k, p in [
                ("fundingrates", symbol),
                ("candlesticks", symbol),
                ("candlesticks", c + "-USDT"),
            ]:
                folder = "swaprates" if k == "fundingrates" else k
                name = f"{p}-{k}-{t:%Y-%m}.zip"
                yield (
                    name,
                    f"https://static.okx.com/cdn/okex/traderecords/{folder}/monthly/{t:%Y%m}/{name}?v=1001",
                )
        for t in pd.date_range(DAYS[0], DAYS[-1] + timedelta(hours=23), freq="100h"):
            stop = (t + timedelta(hours=100)).value // 10**6
            yield (
                f"{c}-{stop}.json",
                API
                + f"market/history-mark-price-candles?instId={symbol}&bar=1H&after={stop}&limit=100",
            )


def download(arg):
    path, url = arg
    for n in range(5):
        try:
            data = (
                path.read_bytes()
                if path.exists()
                else requests.get(url, timeout=30).content
            )
            if path.suffix == ".zip":
                with zipfile.ZipFile(io.BytesIO(data)) as z:
                    assert z.testzip() is None
            else:
                d = json.loads(data)
                assert d["code"] == "0" and d["data"], str(d)[:120]
            if not path.exists():
                path.write_bytes(data)
            return {
                "file": path.name,
                "url": url,
                "sha256": hashlib.sha256(data).hexdigest(),
                "size": len(data),
            }
        except (ValueError, AssertionError, zipfile.BadZipFile, OSError) as e:
            if n == 4:
                print("failed", url, e, flush=True)
                return None
            time.sleep(2**n)


def run(cache):
    cache.mkdir(exist_ok=True, parents=True)
    with ThreadPoolExecutor(5) as pool:
        jobs = []
        for name, url in tasks():
            jobs.append(pool.submit(download, (cache / name, url)))
            if not (cache / name).exists():
                time.sleep(0.16 if name.endswith(".json") else 0.07)
            if len(jobs) % 100 == 0:
                print(len(jobs), flush=True)
        rows = [j.result() for j in jobs]
    assert all(rows)
    (HERE / "sources.json").write_text(json.dumps(rows, indent=2) + "\n")


if __name__ == "__main__":
    run(Path(sys.argv[1]))
