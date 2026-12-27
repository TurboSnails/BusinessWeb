"""Disagreement across three raw sources. This window remains unavailable."""

import csv
import gzip
import hashlib
import io
import json
from decimal import Decimal

import requests

from fetch301 import CACHE, HERE
from repair301 import get


def check():
    t = 1684602000000
    url = "https://public.bybit.com/spot/BTCUSDT/BTCUSDT_2023-05-20.csv.gz"
    p = CACHE.parent / "trades.gz"
    if not p.exists():
        r = requests.get(url, timeout=25)
        r.raise_for_status()
        p.write_bytes(r.content)
    raw = p.read_bytes()
    rows = [
        z
        for z in csv.DictReader(io.StringIO(gzip.decompress(raw).decode()))
        if t <= int(z["timestamp"]) < t + 300000
    ]
    minutes = get(("BTC", "spot", t, t + 300000))
    qty = sum(Decimal(r["volume"]) for r in rows)
    amount = sum(Decimal(r["volume"]) * Decimal(r["price"]) for r in rows)
    assert qty != Decimal(minutes["rows"][0][-2])
    (HERE / "gap.json").write_text(
        json.dumps(
            {
                "minute": minutes,
                "ticks": {
                    "url": url,
                    "sha256": hashlib.sha256(raw).hexdigest(),
                    "n": len(rows),
                    "volume": str(qty),
                    "turnover": str(amount),
                },
            },
            indent=2,
        )
        + "\n"
    )


if __name__ == "__main__":
    check()
