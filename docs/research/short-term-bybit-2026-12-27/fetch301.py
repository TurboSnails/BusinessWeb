"""Cache the Bybit public V5 windows, retaining raw strings and response hashes."""

import csv
import gzip
import hashlib
import io
import json
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path
from threading import local

import requests

HERE = Path(__file__).resolve().parent
CACHE = Path("/tmp/bw301/v5")
DAY = 86400000
FIRST = (date(2021, 8, 1) - date(1970, 1, 1)).days * DAY
STOP = (date(2026, 12, 1) - date(1970, 1, 1)).days * DAY
API = "https://api.bybit.com/v5/market/"
STEP = {"spot": 300000, "linear": 300000, "mark": 3600000, "fund": 28800000}
THREAD = local()


def tasks():
    for c in ["BTC", "ETH"]:
        for k in ["fund", "mark", "spot", "linear"]:
            span = (199 if k == "fund" else 999) * STEP[k]
            for left in range(FIRST, STOP, span):
                yield c, k, left, min(STOP, left + span)


def fetch(q):
    c, k, l, r = q
    path = CACHE / f"{c}-{k}-{l}.json.gz"
    args = {"category": "spot" if k == "spot" else "linear", "symbol": c + "USDT"}
    if k == "fund":
        endpoint = "funding/history"
        args.update(startTime=l, endTime=r - 1, limit=200)
    else:
        endpoint = "mark-price-kline" if k == "mark" else "kline"
        args.update(start=l, end=r - 1, limit=1000, interval=STEP[k] // 60000)
    url = requests.Request("GET", API + endpoint, params=args).prepare().url
    if not path.exists():
        if not hasattr(THREAD, "session"):
            THREAD.session = requests.Session()
        for i in range(5):
            try:
                response = THREAD.session.get(url, timeout=30)
                response.raise_for_status()
                data = response.json()
                if data.get("retCode") != 0:
                    raise ValueError(str(data)[:120])
                path.write_bytes(gzip.compress(response.content, mtime=0))
                break
            except (requests.RequestException, ValueError) as exc:
                if i == 4:
                    print(q, exc, flush=True)
                    return None
                time.sleep(2**i)
    raw = gzip.decompress(path.read_bytes())
    obj = json.loads(raw)
    assert obj["retCode"] == 0
    a = obj["result"]["list"]
    if k != "fund":
        assert obj["result"]["symbol"] == args["symbol"]
    keep = []
    times = []
    outside = []
    for w in a:
        if k == "fund":
            assert w["symbol"] == c + "USDT"
            t = int(w["fundingRateTimestamp"])
            values = [w["fundingRate"]]
        else:
            t = int(w[0])
            values = w[1:5] if k == "mark" else w[1:7]
        if t < l or t >= r:
            outside.append(t)
            continue
        assert t % STEP[k] == 0, (q, t)
        times.append(t)
        if k in ("mark", "fund") or t % DAY in (61200000, 61500000, 64800000):
            keep.append([c, k, t, *values])
    assert times == sorted(set(times), reverse=True)
    return {
        "url": url,
        "rows": len(times),
        "outside": outside,
        "sha256": hashlib.sha256(raw).hexdigest(),
        "absent": sorted(set(range(l, r, STEP[k])) - set(times)),
    }, keep


def main():
    CACHE.mkdir(parents=True, exist_ok=True)
    meta = []
    buf = io.StringIO()
    writer = csv.writer(buf, lineterminator="\n")
    with ThreadPoolExecutor(7) as pool:
        for i, item in enumerate(pool.map(fetch, tasks())):
            if item:
                m, rows = item
                meta.append(m)
                writer.writerows(rows)
            if i % 250 == 0:
                print(i, flush=True)
    assert len(meta) == len(list(tasks()))
    (HERE / "tape.csv.gz").write_bytes(gzip.compress(buf.getvalue().encode(), mtime=0))
    (HERE / "sources.json").write_text(json.dumps(meta, indent=1) + "\n")
    print(len(meta), sum(len(m["absent"]) for m in meta))


if __name__ == "__main__":
    main()
