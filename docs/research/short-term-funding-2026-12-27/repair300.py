"""Recover absent UTC mark hours from checksummed exchange daily files."""

import hashlib
import io
import json
import time
import zipfile
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta

import pandas as pd
import requests

from fetch300 import CACHE, COINS, HERE, ROOT, TYPES


def raw():
    x = pd.read_csv(HERE / "bars.csv.gz", names=["coin", "kind", "ms", "a", "b"])
    x["ts"] = pd.to_datetime(x.ms, unit="ms")
    return x


def get(key):
    c, day = key
    sym = c + "USDT"
    for interval in ("1h", "5m", "1m"):
        name = f"{sym}-{interval}-{day}.zip"
        url = (
            ROOT
            + TYPES["mark"].replace("monthly", "daily")
            + f"/{sym}/{interval}/"
            + name
        )
        p = CACHE / name
        for n in range(3):
            try:
                if not p.exists():
                    r = requests.get(url, timeout=14)
                    if r.status_code == 404:
                        break
                    r.raise_for_status()
                    check = requests.get(url + ".CHECKSUM", timeout=14)
                    check.raise_for_status()
                    assert (
                        hashlib.sha256(r.content).hexdigest() == check.text.split()[0]
                    )
                    p.write_bytes(r.content)
                    p.with_suffix(".sha").write_text(check.text.split()[0])
                data = p.read_bytes()
                sha = hashlib.sha256(data).hexdigest()
                assert sha == p.with_suffix(".sha").read_text()
                with zipfile.ZipFile(io.BytesIO(data)) as z:
                    frame = pd.read_csv(
                        z.open(z.namelist()[0]),
                        header=None,
                        usecols=[0, 1, 2],
                        dtype=str,
                    )
                f = frame[frame[0].str.isdigit()]
                times = pd.to_datetime(f[0].astype("int64"), unit="ms")
                if not times.equals(
                    pd.Series(
                        pd.date_range(
                            day,
                            periods=24 * {"1h": 1, "5m": 12, "1m": 60}[interval],
                            freq=interval.replace("m", "min"),
                        ),
                        index=f.index,
                    )
                ):
                    break
                hourly = (
                    f[[1, 2]]
                    .astype(float)
                    .groupby(times.dt.floor("h"))
                    .agg({1: "first", 2: "max"})
                )
                return {
                    "url": url,
                    "sha": sha,
                    "hours": [
                        [int(t.timestamp() * 1000), o, h]
                        for t, (o, h) in hourly.iterrows()
                    ],
                }
            except requests.RequestException:
                time.sleep(n + 1)
    print("unfilled", key)


def main():
    x = raw()
    days = pd.date_range("2020-03-01", "2026-11-30")
    keys = []
    for c in COINS:
        for k in TYPES:
            part = x[(x.coin == c) & (x.kind == k)]
            times = part.ts
            if k == "rate":
                times = times.dt.round("8h")
            assert not times.duplicated().any()
            expected = pd.DatetimeIndex(
                [
                    d + timedelta(seconds=3600 * h)
                    for d in days
                    for h in {
                        "spot": [17, 18],
                        "perp": [17, 18],
                        "mark": range(24),
                        "rate": [0, 8, 16],
                    }[k]
                ]
            )
            missing = expected.difference(times)
            print(
                c,
                k,
                "missing",
                len(missing),
                missing[:3].tolist(),
                "zero",
                sum(part.a <= 0),
            )
            if k == "mark":
                keys.extend((c, str(d.date())) for d in missing.normalize().unique())
    with ThreadPoolExecutor(5) as pool:
        items = list(pool.map(get, keys))
    assert all(items)
    (HERE / "repairs.json").write_text(json.dumps(items, indent=1) + "\n")


if __name__ == "__main__":
    main()
