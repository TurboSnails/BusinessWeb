"""Unadjusted ETF prices, including delisting and lead periods where available."""

import hashlib
import json
import re
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

from fetch213 import universe, urls
from source213 import CACHE, END, get, write


def nav(k):
    raw = get(urls(k)["nav"], k + "-nav")
    data = json.loads(
        re.search(r"Data_netWorthTrend\s*=\s*(\[.*?\]);", raw.decode())[1]
    )
    values = {
        datetime.fromtimestamp(z["x"] / 1000, timezone(timedelta(hours=8)))
        .date()
        .isoformat(): z["y"]
        for z in data
        if z.get("y")
    }
    return {d: y for d, y in values.items() if d <= END}, hashlib.sha256(
        raw
    ).hexdigest()


def fetch(k):
    hist, sha = nav(k)
    begin = max(2012, int(min(hist)[:4]))
    symbol = ("sz" if k[0] == "1" else "sh") + k
    src = []
    bars = {}
    for y in range(begin, 2027, 2):
        end = min(f"{y + 1}-12-31", END)
        url = f"https://web.ifzq.gtimg.cn/appstock/app/newfqkline/get?param={symbol},day,{y}-01-01,{end},640,"
        key = k + "-qq" + str(y)
        if not (CACHE / key).exists():
            time.sleep(0.4)
        raw = get(url, key)
        obj = json.loads(raw)["data"][symbol]
        src.append([url, hashlib.sha256(raw).hexdigest()])
        rows = obj.get("day") or []
        assert len(rows) < 640 or rows[0][0] < f"{y}-01-01"
        for row in rows:
            d = row[0]
            if d < f"{y}-01-01":
                continue
            assert d <= end and d not in bars
            bars[d] = [float(row[i]) for i in [1, 2, 3, 4, 5, 8]]
    assert bars
    return {
        "bars": bars,
        "nav": hist,
        "nav_sha": sha,
        "nav_url": urls(k)["nav"],
        "src": src,
    }


def main():
    jobs = {}
    with ThreadPoolExecutor(4) as pool:
        for k in sorted(universe()):
            if not (CACHE / (k + "-nav")).exists():
                time.sleep(0.35)
            jobs[k] = pool.submit(fetch, k)
        data = {}
        for k, f in jobs.items():
            if f.exception():
                print("failed", k, str(f.exception())[:160], flush=True)
            else:
                data[k] = f.result()
                if len(data) % 10 == 0:
                    print(len(data), flush=True)
    print(len(data), "completed")
    if len(data) == len(jobs):
        write("quotes.json.gz", data)


if __name__ == "__main__":
    main()
