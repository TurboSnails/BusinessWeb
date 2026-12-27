"""Compare SHA-verified CFFEX monthly archives against the exchange's daily XML."""

import hashlib
import subprocess
import sys
import time
import xml.etree.ElementTree as ET
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from extract285 import PAIR, dump, read

CACHE = Path("/tmp/bw285/daily")


def get(d, ids):
    digits = d.replace("-", "")
    url = f"http://www.cffex.com.cn/sj/hqsj/rtj/{digits[:6]}/{digits[6:]}/index.xml"
    path = CACHE / (d + ".xml")
    for pause in [0.4, 2]:
        try:
            time.sleep(pause)
            data = (
                path.read_bytes()
                if path.exists()
                else subprocess.check_output(
                    ["curl", "-fsSL", "--compressed", "--max-time", "15", url],
                    stderr=subprocess.DEVNULL,
                )
            )
            root = ET.fromstring(data)
            rows = {}
            for item in root.findall("dailydata"):
                k = item.findtext("instrumentid").strip()
                if k in ids:
                    assert item.findtext("tradingday").strip() == digits
                    rows[k] = [
                        float(item.findtext(f) or 0)
                        for f in ("openprice", "settlementprice", "volume", "turnover")
                    ]
            if rows:
                path.write_bytes(data)
                return {
                    "url": url,
                    "sha256": hashlib.sha256(data).hexdigest(),
                    "rows": rows,
                }
        except (ET.ParseError, ValueError, subprocess.CalledProcessError):
            continue
    return {"url": url, "rows": {}}


def main():
    todo = defaultdict(set)
    for key, t in read("trades.json.gz").items():
        for x in t:
            for d in (x["day"], x["expiry"]):
                todo[d].update([x["id"], PAIR[key[:2]] + x["ym"]])
    if "--fetch" in sys.argv:
        CACHE.mkdir(parents=True, exist_ok=True)
        with ThreadPoolExecutor(4) as pool:
            jobs = {d: pool.submit(get, d, ids) for d, ids in sorted(todo.items())}
            dump("daily.json.gz", {d: v.result() for d, v in jobs.items()})
    daily = read("daily.json.gz")
    raw = read("chains.json.gz")
    misses = []
    different = []
    n = 0
    for d, ids in todo.items():
        for k in sorted(ids):
            if k not in daily[d]["rows"]:
                misses.append([d, k])
                continue
            src = raw[k[2:6]][d][k]
            actual = daily[d]["rows"][k]
            expected = [src[0] or 0, src[7], src[3], src[4] * 10000]
            if any(
                abs(a - b) > tol
                for a, b, tol in zip(
                    actual, expected, [1e-6, 1e-6, 0, 1.01], strict=True
                )
            ):
                different.append([d, k, actual, expected])
            n += 1
    print("XML", len(todo), n, len(misses), len(different), misses[:3], different[:2])
    dump(
        "cross.json",
        {"days": len(todo), "n": n, "missing": misses, "different": different},
    )


if __name__ == "__main__":
    main()
