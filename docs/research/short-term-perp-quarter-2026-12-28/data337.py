"""Keep quarter-specific prices without splicing or forward filling gaps."""

import hashlib
import json
import sys
import zipfile

import pandas as pd
from fetch337 import CACHE, HERE, calendar_days

sys.path.insert(0, str(HERE.parent / "short-term-funding-2026-12-27"))
# isort: split
import data300
from repair300 import raw


def save(d, name):
    d.to_csv(
        HERE / (name + ".csv.gz"),
        index=False,
        compression={"method": "gzip", "mtime": 0},
    )


def extract():
    items = json.loads((HERE / "sources.json").read_text())
    assert len(items) == 396
    groups = {"perp": [], "delivery": [], "mark": []}
    for r in items:
        file = CACHE / r["name"]
        assert hashlib.sha256(file.read_bytes()).hexdigest() == r["sha"]
        with zipfile.ZipFile(file) as z:
            has_header = not z.open(z.namelist()[0]).read(1).isdigit()
        d = pd.read_csv(
            file, header=0 if has_header else None, usecols=[0, 1, 2, 3, 5, 7]
        )
        d.columns = ["t", "open", "high", "low", "volume", "amount"]
        d["t"] = pd.to_datetime(d.t, unit="ms")
        d = d[d.t < pd.Timestamp(r["expiry"])].copy()
        d["expiry"] = r["expiry"]
        d["coin"] = r["coin"]
        if r["kind"] != "mark":
            d = d[
                (d.t.dt.hour.eq(16) & d.t.dt.minute.between(30, 50))
                | (d.t.dt.hour.isin([17, 18, 19]) & d.t.dt.minute.eq(0))
            ]
            d = d[["coin", "expiry", "t", "volume", "amount", "low", "high"]]
        else:
            d = d[["coin", "expiry", "t", "open", "high", "low"]]
        groups[r["kind"]].append(d)
    for k, v in groups.items():
        d = pd.concat(v)
        assert not d.duplicated(["coin", "t"]).any()
        save(d, k)
        print(k, len(d))
    coverage()


def coverage():
    for k in ["perp", "delivery", "mark"]:
        d = load(k)
        for c in ["BTC", "ETH"]:
            a = d[d.coin == c]
            for expiry in list(calendar_days())[1:]:
                end = pd.Timestamp(expiry)
                start = end.to_period("Q").start_time
                g = a[a.expiry == str(expiry)]
                need = pd.date_range(
                    start, end, inclusive="left", freq="h" if k == "mark" else "5min"
                )
                if k != "mark":
                    need = need[
                        ((need.hour == 16) & (need.minute >= 30) & (need.minute <= 50))
                        | (need.hour.isin([17, 18, 19]) & (need.minute == 0))
                    ]
                absent = need.difference(g.t)
                if len(absent):
                    print(c, k, expiry, len(absent), absent[0], absent[-1])
            if k != "mark":
                print(k, c, "zero", a.volume.eq(0).sum())


def load(k):
    return pd.read_csv(HERE / (k + ".csv.gz"), parse_dates=["t"])


def funding(coin):
    return data300.read(coin, raw())


if __name__ == "__main__":
    extract()
