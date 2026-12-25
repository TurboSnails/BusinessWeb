"""Cache source documents separately. No signal, return or position calculation."""

import re
import sys
import time
from concurrent.futures import ThreadPoolExecutor

from source213 import CACHE, get, read


def universe():
    x = read("distribution.json.gz")["rows"]
    return {
        k: n
        for k, n, _, d, *_ in x
        if "ETF" in n
        and d >= "2013"
        and not re.search("港|恒生|香港|标普500|纳斯达克", n)
    }


def urls(k):
    return {
        "notes": f"https://api.fund.eastmoney.com/f10/JJGG?fundcode={k}&pageIndex=1&pageSize=100&type=2",
        "profile": f"https://fundf10.eastmoney.com/jbgk_{k}.html",
        "action": f"https://fundf10.eastmoney.com/fhsp_{k}.html",
        "nav": f"https://fund.eastmoney.com/pingzhongdata/{k}.js",
    }


def collect(kinds):
    jobs = {}
    with ThreadPoolExecutor(5) as pool:
        for k in sorted(universe()):
            for tag in kinds:
                key = k + "-" + tag
                if not (CACHE / key).exists():
                    time.sleep(0.28)
                jobs[key] = pool.submit(get, urls(k)[tag], key)
            if len(jobs) % (len(kinds) * 20) == 0:
                print(len(jobs), flush=True)
    for key, job in jobs.items():
        if job.exception():
            print(key, job.exception(), flush=True)


if __name__ == "__main__":
    collect(sys.argv[1:] or ["notes", "profile", "action"])
