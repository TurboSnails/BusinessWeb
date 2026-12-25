"""Independent daily OHLC and volume consistency check from public Tencent bars."""

import json
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor

from fetch199 import AUDIT, CACHE, HERE, read, write

URL = "https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param="


def one(o):
    k = o["code"]
    code = ("sh" if k.startswith("11") else "sz") + k
    dest = CACHE.parent / ("qq" + code + ".json")
    start, end = o["date"], o["end"]
    url = URL + f"{code},day,{start},{end},40,"
    for delay in (0, 3):
        if delay:
            time.sleep(delay)
        try:
            raw = (
                dest.read_bytes()
                if dest.exists()
                else subprocess.check_output(
                    ["curl", "-fsSL", "--compressed", "--max-time", "15", url]
                )
            )
            quotes = json.loads(raw)["data"][code].get("day", [])
            if not dest.exists():
                dest.write_bytes(raw)
            return {
                day: [float(x) for x in values[:5]]
                for day, *values in quotes
                if day in (o["entry"], end)
            }
        except (ValueError, subprocess.CalledProcessError, TypeError, KeyError):
            continue
    return {}


def main():
    CACHE.parent.mkdir(exist_ok=True)
    rows = read(AUDIT / "book.json.gz")["later"]["15"]["orders"]
    futures = {}
    with ThreadPoolExecutor(2) as pool:
        for o in rows:
            if not list(CACHE.parent.glob("qq??" + o["code"] + ".json")):
                time.sleep(0.68)
            futures[o["code"]] = pool.submit(one, o)
    result = {k: v.result() for k, v in futures.items()}
    print(sum(map(len, result.values())))
    write(HERE / "daily.json.gz", result)


if __name__ == "__main__":
    main()
