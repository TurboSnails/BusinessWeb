"""Recover absent scheduled hours and five-minute windows from daily files."""

import csv
import hashlib
import io
import json
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta

import pandas as pd
from fetch333 import CACHE, HERE, MINUTES, ROOT, download, extract

COLS = ["coin", "kind", "ms", "a", "b", "c"]
DAYS = pd.date_range("2020-09-01", "2026-11-30")


def raw():
    df = pd.read_csv(HERE / "bars.csv.gz", names=COLS)
    df["ts"] = pd.to_datetime(df.ms, unit="ms")
    assert not df.duplicated(["coin", "kind", "ts"]).any()
    return df


def missing(df):
    out = {}
    for (c, k), v in df.groupby(["coin", "kind"]):
        r = pd.date_range(
            DAYS[0],
            DAYS[-1] + timedelta(days=1),
            freq="h" if k == "mark" else "5min",
            inclusive="left",
        )
        if k != "mark":
            r = r[(r.hour * 60 + r.minute).isin(MINUTES)]
        for t in r.difference(v.ts):
            out.setdefault((c, k, str(t.date())), []).append(int(t.value // 10**6))
    return out


def get(entry):
    (c, k, d), needed = entry
    sym = c + ("USDT" if k == "spot" else "USD_PERP")
    hz = "1h" if k == "mark" else "5m"
    directory = {
        "spot": "spot/daily/klines",
        "perp": "futures/cm/daily/klines",
        "mark": "futures/cm/daily/markPriceKlines",
    }[k]
    name = f"{sym}-{hz}-{d}.zip"
    url = f"{ROOT}{directory}/{sym}/{hz}/{name}"
    p = CACHE / name
    if not p.exists():
        content = download(url)
        digest = download(url + ".CHECKSUM").decode().split()[0]
        assert hashlib.sha256(content).hexdigest() == digest
        p.write_bytes(content)
        p.with_suffix(".sha").write_text(digest)
    sha = hashlib.sha256(p.read_bytes()).hexdigest()
    assert sha == p.with_suffix(".sha").read_text()
    rec = {"coin": c, "kind": k, "day": d, "sha": sha, "url": url}
    buf = io.StringIO()
    extract(rec, p, csv.writer(buf))
    rec["recovered"] = [
        r for r in csv.reader(io.StringIO(buf.getvalue())) if int(r[2]) in needed
    ]
    print(c, k, d, len(needed), len(rec["recovered"]), flush=True)
    return rec


if __name__ == "__main__":
    CACHE.mkdir(exist_ok=True, parents=True)
    with ThreadPoolExecutor(5) as pool:
        rows = list(pool.map(get, missing(raw()).items()))
    (HERE / "repairs.json").write_text(json.dumps(rows, indent=2) + "\n")
