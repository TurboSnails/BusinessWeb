"""Check official Binance one-minute archive packages for the frozen L-333 orders."""

import hashlib
import json
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pandas as pd

HERE = Path(__file__).resolve().parent
OLD = HERE.parent / "short-term-inverse-carry-2026-12-28"
sys.path.insert(0, str(OLD))
# isort: split
from fetch333 import ROOT, download

CACHE = Path("/tmp/bw335/one")


def orders():
    d = pd.read_csv(OLD / "orders.csv.gz")
    a = d[d["mode"] == "normal"].copy()
    assert len(a) == 87 and (a.period == "main").all() and not a.delayed.any()
    return a


def task(coin, kind, period):
    code = coin + ("USDT" if kind == "spot" else "USD_PERP")
    group = "monthly" if len(period) == 7 else "daily"
    market = "spot" if kind == "spot" else "futures/cm"
    category = "markPriceKlines" if kind == "mark" else "klines"
    path = f"{market}/{group}/{category}/{code}/1m/{code}-1m-{period}.zip"
    return {"coin": coin, "kind": kind, "period": period, "url": ROOT + path}


def fetch(item):
    key = "-".join(item[k] for k in ["coin", "kind", "period"])
    p = CACHE / (key + ".zip")
    p.parent.mkdir(exist_ok=True, parents=True)
    h = p.with_suffix(".sha")
    if not h.exists():
        digest = download(item["url"] + ".CHECKSUM").decode().split()[0]
        h.write_text(digest)
    if not p.exists():
        b = download(item["url"])
        assert hashlib.sha256(b).hexdigest() == h.read_text()
        p.write_bytes(b)
    sha = hashlib.sha256(p.read_bytes()).hexdigest()
    assert h.read_text() == sha
    return {**item, "key": key, "sha256": sha, "size": p.stat().st_size}


def main():
    keys = sorted(
        {
            (r.coin, k, str(m))
            for r in orders().itertuples()
            for k in ["spot", "perp", "mark"]
            for m in pd.period_range(r.day, r.exit, freq="M")
        }
    )
    assert len(keys) == 156
    with ThreadPoolExecutor(5) as pool:
        rows = list(pool.map(fetch, [task(*k) for k in keys]))
    (HERE / "sources.json").write_text(json.dumps(rows, indent=2) + "\n")
    print(len(rows), sum(r["size"] for r in rows))


if __name__ == "__main__":
    main()
