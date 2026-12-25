"""Relabeled two-bar subsets of neigezhu/china-etf-1min-ohlcv (Apache 2.0)."""

import hashlib
import subprocess
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pandas as pd

from source213 import CACHE, read, write

VERSION = "4b7e48c1e8265cc7d25baee55879dd5bbb24f74d"


def need():
    jobs = defaultdict(set)
    for e in read("events.json.gz")["cross"]["events"]:
        t = e["trades"]["open"]
        if t["qty"] and "2015" <= e["entry"] and t["end"] <= "2026-08-20":
            jobs[e["code"]].update([e["entry"], t["end"]])
    return jobs


def fetch(k, dates):
    ven = "SZ" if k[0] == "1" else "SH"
    url = f"https://huggingface.co/datasets/neigezhu/china-etf-1min-ohlcv/resolve/{VERSION}/data/etf_1m/{ven}/{k}.parquet"
    file = Path("/tmp/min203") / (k + ".parquet")
    if not file.exists():
        file = CACHE / file.name
    if not file.exists():
        part = file.with_suffix(".part")
        subprocess.run(
            ["curl", "--retry", "1", "--max-time", "65", "-fsSL", url, "-o", str(part)],
            check=True,
        )
        part.rename(file)
    q = pd.read_parquet(file)
    assert q.symbol.eq(k).all() and q.exchange.eq(ven).all() and q.timestamp.is_unique
    x = q[q.timestamp.dt.normalize().isin(pd.to_datetime(sorted(dates)))]
    out = {d: {} for d in sorted(dates)}
    for z in x.itertuples():
        d, t = z.timestamp.strftime("%F %H:%M").split()
        if t in ("09:30", "09:31"):
            out[d][t] = [round(v, 3) for v in [z.open, z.high, z.low, z.close]] + [
                int(z.volume),
                round(z.turnover, 2),
            ]
    return {
        "url": url,
        "sha": hashlib.sha256(file.read_bytes()).hexdigest(),
        "bars": out,
    }


def main():
    out = {}
    with ThreadPoolExecutor(5) as pool:
        jobs = {
            k: pool.submit(fetch, k, d)
            for k, d in sorted(need().items())
            if k
            in {"510050", "510210", "510300", "510500", "588000", "159845", "159915"}
        }
        print(len(jobs))
        for k, f in jobs.items():
            if f.exception():
                print("missing", k, str(f.exception())[:90])
                continue
            out[k] = f.result()
            if len(out) % 10 == 0:
                print(len(out))
    write("minute.json.gz", out)


if __name__ == "__main__":
    main()
