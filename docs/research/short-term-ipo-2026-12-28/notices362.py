"""Retrieve the issuance, subscription count and lottery announcements for the coverage audit."""

import sys
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from pathlib import Path

from draw362 import f, write

MISSING = {
    "688086": "2020-02-19",
    "688555": "2020-06-12",
    "301030": "2021-07-15",
    "688121": "2021-08-30",
    "301117": "2022-01-07",
    "301139": "2022-06-30",
    "688496": "2022-12-21",
}
OFFER = {
    "688086": "2020-02-14",
    "688555": "2020-06-09",
    "301030": "2021-07-12",
    "688121": "2021-08-25",
    "301117": "2022-01-04",
    "301139": "2022-06-27",
    "688496": "2022-12-16",
}


def task(pair):
    code, pay = pair
    d = date.fromisoformat(pay)
    for key in ("中签率", "中签结果", "上市发行公告"):
        begin, end = (
            (OFFER[code], OFFER[code])
            if key == "上市发行公告"
            else (str(d - timedelta(days=9)), pay)
        )
        for part in f.query(begin, end, key):
            for r in part["rows"]:
                if (
                    r["stock"] == code
                    and key in r["title"]
                    and "债" not in r["title"]
                    and "提示" not in r["title"]
                ):
                    print(code, r["title"], r["path"], flush=True)
                    time.sleep(0.5)
                    f.f.load(f.f.PDF + r["path"])
                    write(f.f.CACHE / (code + key + ".gz"), r)


if __name__ == "__main__":
    f.f.CACHE = Path(sys.argv[1])
    f.f.CACHE.mkdir(exist_ok=True)
    with ThreadPoolExecutor(2) as pool:
        list(pool.map(task, MISSING.items()))
