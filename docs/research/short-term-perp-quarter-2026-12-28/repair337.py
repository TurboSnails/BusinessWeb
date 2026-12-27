"""Patch missing quarterly mark hours from daily archives, retaining SHA256 for each."""

import hashlib
import io
import json
import zipfile
from concurrent.futures import ThreadPoolExecutor

import pandas as pd
import requests
from data337 import HERE, load, save
from fetch337 import CACHE, ROOT


def patch(task):
    c, e, day = task
    symbol = c + "USDT_" + pd.Timestamp(e).strftime("%y%m%d")
    for span in ("1h", "5m", "1m"):
        name = f"{symbol}-{span}-{day}.zip"
        url = f"{ROOT}futures/um/daily/markPriceKlines/{symbol}/{span}/{name}"
        f = CACHE / name
        if not f.exists():
            q = requests.get(url, timeout=20)
            if q.status_code == 404:
                continue
            q.raise_for_status()
            digest = requests.get(url + ".CHECKSUM", timeout=20).text.split()[0]
            assert hashlib.sha256(q.content).hexdigest() == digest
            f.write_bytes(q.content)
            f.with_suffix(".sha").write_text(digest)
        assert (
            hashlib.sha256(f.read_bytes()).hexdigest()
            == f.with_suffix(".sha").read_text()
        )
        with zipfile.ZipFile(f) as z:
            s = z.read(z.namelist()[0])
        g = pd.read_csv(
            io.BytesIO(s), header=None if s[:1].isdigit() else 0, usecols=[0, 1, 2, 3]
        )
        g.columns = ["time", "open", "high", "low"]
        g.index = pd.to_datetime(g.time, unit="ms")
        assert g.index.equals(
            pd.date_range(
                day,
                periods={"1h": 24, "5m": 288, "1m": 1440}[span],
                freq=span.replace("m", "min"),
            )
        )
        h = g.resample("h").agg({"open": "first", "high": "max", "low": "min"})
        h.index.name = "t"
        return h.reset_index().assign(coin=c, expiry=e), {
            "sha": f.with_suffix(".sha").read_text(),
            "url": url,
        }
    raise ValueError(task)


def main():
    d = load("mark")
    tasks = []
    for (c, e), g in d.groupby(["coin", "expiry"]):
        a = pd.Timestamp(e).to_period("Q").start_time
        diff = pd.date_range(a, e, inclusive="left", freq="h").difference(g.t)
        tasks.extend((c, e, str(v.date())) for v in diff.normalize().unique())
    with ThreadPoolExecutor(5) as pool:
        rows, sources = zip(*pool.map(patch, tasks), strict=True)
    print(len(rows))
    save(pd.concat(rows), "repaired")
    (HERE / "repairs.json").write_text(json.dumps(sources, indent=1) + "\n")


if __name__ == "__main__":
    main()
