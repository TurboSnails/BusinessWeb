"""Reconcile full time windows and aggressor sides to independently published minute candles."""

import csv
import gzip
import io
import json
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from decimal import Decimal
from pathlib import Path
from zipfile import ZipFile

from fetch322 import HERE, download, tasks


def one(cache, item):
    k, url, action = item
    coin = k[:3] + "USDT"
    url = url.replace("aggTrades/" + coin + "/", f"klines/{coin}/1m/").replace(
        "-aggTrades-", "-1m-"
    )
    _, src = download(cache, (k, url, action))
    start = int(
        datetime.fromisoformat(k[4:14] + "T17:00:00").replace(tzinfo=UTC).timestamp()
    )
    n = 5 if action == "date" else 120
    window = []
    with ZipFile(cache / (k + ".zip")) as z:
        for line in z.read(z.namelist()[0]).decode().splitlines():
            row = line.split(",")
            if not row[0].isdigit():
                continue
            ts = int(row[0]) // (1000000 if len(row[0]) == 16 else 1000)
            if start <= ts < start + n * 60:
                window.append(
                    [k, (ts - start) // 60, row[5], row[7], row[8], row[9], row[10]]
                )
    assert [r[1] for r in window] == list(range(n)), k
    return k, src, window


def obtain(cache):
    cache.mkdir(exist_ok=True, parents=True)
    with ThreadPoolExecutor(6) as p:
        data = list(p.map(lambda t: one(cache, t), tasks()))
    (HERE / "minute-sources.json").write_text(
        json.dumps({k: v for k, v, _ in data}, indent=2) + "\n"
    )
    output = io.StringIO()
    w = csv.writer(output)
    w.writerow(["key", "minute", "qty", "quote", "count", "buy", "buyQuote"])
    for _, _, rows in data:
        w.writerows(rows)
    (HERE / "minutes.csv.gz").write_bytes(
        gzip.compress(output.getvalue().encode(), mtime=0)
    )


def check():
    from compare322 import rebuild

    seconds = {}
    for r in csv.DictReader(io.TextIOWrapper(rebuild())):
        key = r["key"], int(r["second"]) // 60
        v = seconds.setdefault(key, [0] * 4)
        for i, c in enumerate(["buyAtoms", "sellAtoms", "buyQuote", "sellQuote"]):
            v[i] += Decimal(r[c])
    refs = {
        r["key"]: r for r in json.loads((HERE / "trades.json").read_text())["counts"]
    }
    count = {}
    mismatch = []
    with gzip.open(HERE / "minutes.csv.gz", "rt") as f:
        for r in csv.DictReader(f):
            k = r["key"]
            count[k] = count.get(k, 0) + int(r["count"])
            b, a, v, w = seconds.pop((k, int(r["minute"])), [Decimal(0)] * 4)
            errors = [
                (a + b) / 10**8 - Decimal(r["qty"]),
                b / 10**8 - Decimal(r["buy"]),
                v + w - Decimal(r["quote"]),
                v - Decimal(r["buyQuote"]),
            ]
            if errors[0] or errors[1] or max(map(abs, errors[2:])) > Decimal(".000001"):
                mismatch.append([k, r["minute"], *map(float, errors)])
    assert not seconds and count.keys() == refs.keys()
    bad = {
        k: n - refs[k]["inWindow"] for k, n in count.items() if n != refs[k]["inWindow"]
    }
    print(
        "Minute volume discrepancies:",
        len(mismatch),
        mismatch[:3],
        "Counts:",
        len(bad),
        list(bad.items())[:3],
    )
    (HERE / "minute-check.json").write_text(
        json.dumps({"candleMinusTradeCount": bad, "volumeErrors": mismatch}, indent=2)
        + "\n"
    )


if __name__ == "__main__":
    if len(sys.argv) > 1:
        obtain(Path(sys.argv[1]))
    else:
        check()
