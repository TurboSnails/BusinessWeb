"""Fetch only ETF first-bar checks for existing L-213 observation dates."""

import gzip
import hashlib
import json
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
PREV = HERE.parent / "short-term-etf-dividend-2026-12-25"
CACHE = Path("/tmp/etf214")
URL = "https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData"
START = {5: "2026-07-27", 30: "2024-06-03", 60: "2022-09-05"}


def read(file):
    b = file.read_bytes()
    return json.loads(gzip.decompress(b) if file.suffix == ".gz" else b)


def write(file, x):
    b = (
        json.dumps(
            x,
            ensure_ascii=False,
            allow_nan=False,
            indent=None if file.suffix == ".gz" else 2,
        )
        + "\n"
    ).encode()
    file.write_bytes(gzip.compress(b, mtime=0) if file.suffix == ".gz" else b)


def needed():
    jobs = {}
    for e in read(PREV / "events.json.gz")["cross"]["events"]:
        for m, d in START.items():
            if e["entry"] < d:
                continue
            for k in [e["code"], e["peer"]]:
                if k:
                    jobs.setdefault((k, m), set()).update([e["entry"], e["ex"]])
    return jobs


def capture(k, m, dates):
    sym = ("sz" if k[0] == "1" else "sh") + k
    url = f"{URL}?symbol={sym}&scale={m}&ma=no&datalen=5001"
    file = CACHE / f"{k}-{m}.json"
    if not file.exists():
        time.sleep(1.1)
        raw = subprocess.check_output(
            ["curl", "-fsSL", "--retry", "2", "--max-time", "35", url]
        )
        assert isinstance(json.loads(raw), list)
        file.write_bytes(raw)
    x = read(file)
    bars = {d: [] for d in sorted(dates)}
    for z in x:
        d, t = z["day"].split()
        if d in bars:
            bars[d].append(
                [
                    t[:5],
                    *[float(z[f]) for f in ("open", "high", "low", "close", "volume")],
                ]
            )
    return {
        "url": url,
        "sha256": hashlib.sha256(file.read_bytes()).hexdigest(),
        "bars": bars,
    }


def main():
    CACHE.mkdir(exist_ok=True)
    with ThreadPoolExecutor(4) as pool:
        jobs = {
            key: pool.submit(capture, *key, dates)
            for key, dates in sorted(needed().items())
        }
        print(len(jobs))
        result = {}
        for i, ((k, m), f) in enumerate(jobs.items()):
            if f.exception():
                print("failed", k, m, str(f.exception())[:100])
                continue
            result[f"{k}-{m}"] = f.result()
            if i % 20 == 0:
                print(i)
    assert len(result) == len(jobs)
    write(HERE / "intraday.json.gz", result)


if __name__ == "__main__":
    main()
