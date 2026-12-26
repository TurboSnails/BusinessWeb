"""Bounded unadjusted five-minute event windows, no outcome-dependent requests."""

import csv
import gzip
import json
import signal
import sys
import time
from pathlib import Path

import baostock as bs

HERE = Path(__file__).resolve().parent
OLD = HERE.parent / "short-term-shareholder-filter-2026-12-26"
CACHE = Path("/tmp/L243/bars")
FIELDS = "date,time,open,high,low,close,volume,amount"


def windows():
    with (OLD / "slots.csv").open() as f:
        w = sorted(
            {
                (r["code"], r["day"], r["buy"])
                for r in csv.DictReader(f)
                if r["day"] >= "2020-01-01"
            }
        )
    assert len(w) == 1375 and all(
        "2020-01-01" <= a < b < "2023-11-01" and c.startswith(("00", "30", "60", "68"))
        for c, a, b in w
    )
    return w


def get(w):
    code, a, b = w
    assert a < b < "2023-11-01"
    key = ("sh." if code.startswith("6") else "sz.") + code
    signal.alarm(45)
    r = bs.query_history_k_data_plus(
        key, FIELDS, start_date=a, end_date=b, frequency="5", adjustflag="3"
    )
    assert r.error_code == "0", (code, r.error_msg)
    rows = []
    while r.next():
        row = r.get_row_data()
        assert len(row) == 8 and row[0] in (a, b)
        rows.append(row)
    assert r.error_code == "0"
    signal.alarm(0)
    return rows


def cache(w):
    return CACHE / ("_".join(w) + ".gz")


def fetch(k, n):
    CACHE.mkdir(exist_ok=True, parents=True)
    todo = [w for w in windows()[k::n] if not cache(w).exists()]
    if not todo:
        return
    signal.alarm(45)
    assert bs.login().error_code == "0"
    signal.alarm(0)
    try:
        for idx, w in enumerate(todo):
            rows = get(w)
            f = cache(w)
            tmp = f.with_suffix(".tmp")
            tmp.write_bytes(gzip.compress(json.dumps(rows).encode(), mtime=0))
            tmp.replace(f)
            if idx % 40 == 0:
                print(k, idx, len(todo), len(rows), flush=True)
            time.sleep(0.12)
    finally:
        bs.logout()


def archive():
    rows = [[*w, json.loads(gzip.decompress(cache(w).read_bytes()))] for w in windows()]
    (HERE / "minutes.json.gz").write_bytes(
        gzip.compress(json.dumps(rows, separators=(",", ":")).encode(), mtime=0)
    )


if __name__ == "__main__":
    if len(sys.argv) == 1:
        archive()
    else:
        fetch(int(sys.argv[1]), int(sys.argv[2]))
