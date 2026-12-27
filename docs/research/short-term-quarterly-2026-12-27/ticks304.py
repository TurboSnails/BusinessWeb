"""Aggregate official historical prints by second and taker side, for the fixed audit sample."""

import datetime as dt
import hashlib
import json
import time
from concurrent.futures import ThreadPoolExecutor

import pandas as pd
import requests

from fetch304 import CACHE, HERE, ROOT


def fetch(task):
    c, d, h, leg = task
    expiry = dt.date.fromisoformat(d)
    day = expiry - dt.timedelta(days=h)
    sym = c + "USDT" + ("" if leg == "spot" else expiry.strftime("_%y%m%d"))
    folder = "spot" if leg == "spot" else "futures/um"
    name = f"{sym}-aggTrades-{day}.zip"
    url = f"{ROOT}{folder}/daily/aggTrades/{sym}/{name}"
    f = CACHE / name
    for n in range(4):
        try:
            if not f.exists():
                r = requests.get(url, timeout=65)
                r.raise_for_status()
                check = requests.get(url + ".CHECKSUM", timeout=20)
                check.raise_for_status()
                assert check.text.split()[0] == hashlib.sha256(r.content).hexdigest()
                f.with_suffix(".sha").write_text(check.text.split()[0])
                f.write_bytes(r.content)
            sha = hashlib.sha256(f.read_bytes()).hexdigest()
            assert sha == f.with_suffix(".sha").read_text()
            break
        except (requests.RequestException, AssertionError, IndexError):
            if n == 3:
                raise
            time.sleep(1 + n)
    first = pd.read_csv(f, nrows=1, header=None)
    skip = int(not str(first.iat[0, 0]).isdigit())
    t = pd.read_csv(f, header=None, skiprows=skip, usecols=[1, 2, 5, 6])
    t.columns = ["price", "volume", "ms", "maker"]
    assert (
        t.maker.dtype == bool
        and t.ms.between(
            pd.Timestamp(day).value // 10**6,
            pd.Timestamp(day).value // 10**6 + 86399999,
        ).all()
    )
    t["sec"] = t.ms // 1000 % 86400
    t = t[(t.sec >= 6 * 3600) & (t.sec < (460 if not h else 420) * 60)].copy()
    t["amount"] = t.price * t.volume
    a = t.groupby(["sec", "maker"])[["volume", "amount"]].sum().reset_index()
    a["coin"], a["expiry"], a["days"], a["leg"] = c, d, h, leg
    print(name, len(a), flush=True)
    return {"url": url, "sha": sha, "groups": len(a)}, a


if __name__ == "__main__":
    CACHE.mkdir(exist_ok=True, parents=True)
    s = pd.read_csv(HERE / "signals.csv.gz")
    tasks = sorted(
        {
            (r.coin, r.expiry, h, leg)
            for r in s[s.premium > 0.0036].itertuples()
            for h in [0, r.hold]
            for leg in ["spot", "delivery"]
        }
    )
    with ThreadPoolExecutor(4) as pool:
        results = list(pool.map(fetch, tasks))
    (HERE / "tickSources.json").write_text(
        json.dumps([x[0] for x in results], indent=2) + "\n"
    )
    pd.concat([x[1] for x in results]).to_csv(
        HERE / "seconds.csv.gz", index=False, compression={"method": "gzip", "mtime": 0}
    )
