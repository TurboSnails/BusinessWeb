"""Independent daily prices for all held tickets. Refetch only on request."""

import hashlib
import json
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from pathlib import Path

import pandas as pd

from fetch211 import HERE, write

CACHE = Path("/tmp/cba211/tencent")
URL = "https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param="


def get(k, dates):
    name = ("sh" if k.startswith("11") else "sz") + k
    items = []
    while dates:
        start = min(dates)
        cutoff = (date.fromisoformat(start) + timedelta(days=600)).isoformat()
        wanted = {d for d in dates if d <= cutoff}
        end = max(wanted)
        url = URL + f"{name},day,{start},{end},640,"
        path = CACHE / f"{k}_{start}_{end}.json"
        if not path.exists():
            data = subprocess.check_output(
                [
                    "curl",
                    "-fsSL",
                    "--compressed",
                    "--retry",
                    "2",
                    "--max-time",
                    "20",
                    url,
                ]
            )
            if json.loads(data).get("data"):
                path.write_bytes(data)
        else:
            data = path.read_bytes()
        obj = json.loads(data)
        z = (obj.get("data") or {}).get(name, {})
        rows = [row[:6] for row in z.get("day", []) if row[0] in wanted]
        items.append(
            {
                "url": url,
                "sha256": hashlib.sha256(data).hexdigest(),
                "rows": rows,
                "wanted": sorted(wanted),
            }
        )
        dates = dates - wanted
    return items


def fetch():
    t = pd.read_csv(HERE / "targets.csv", dtype={"code": str})
    CACHE.mkdir(parents=True, exist_ok=True)
    jobs = {}
    with ThreadPoolExecutor(4) as pool:
        for i, (k, v) in enumerate(t[t.scale == 60].groupby("code")):
            if not list(CACHE.glob(k + "_*.json")):
                time.sleep(0.30)
            jobs[k] = pool.submit(get, k, set(v.entry) | set(v.end))
            if i % 50 == 0:
                print(i, flush=True)
    data = {k: v.result() for k, v in jobs.items()}
    write(HERE / "vendor.json.gz", data)
    print("fetched", len(data))


if __name__ == "__main__":
    fetch()
