"""Collect both legs of the original orders at one-minute resolution."""

import datetime as dt
import hashlib
import json
import time
import zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pandas as pd
import requests

HERE = Path(__file__).resolve().parent
CACHE = Path("/tmp/bw337/zip")
ROOT = "https://data.binance.vision/data/"


def get(task):
    d, c, k, month = task
    sym = c + "USDT" + ("" if k == "perp" else d.strftime("_%y%m%d"))
    span = "1m"
    folder = "futures/um"
    kind = "markPriceKlines" if k == "mark" else "klines"
    name = f"{sym}-{span}-{month}.zip"
    url = f"{ROOT}{folder}/monthly/{kind}/{sym}/{span}/{name}"
    f = CACHE / name
    for n in range(4):
        try:
            if not f.exists() or not f.with_suffix(".sha").exists():
                r = requests.get(url, timeout=35)
                r.raise_for_status()
                check = requests.get(url + ".CHECKSUM", timeout=20)
                check.raise_for_status()
                assert check.text.split()[0] == hashlib.sha256(r.content).hexdigest()
                f.write_bytes(r.content)
                f.with_suffix(".sha").write_text(check.text.split()[0])
            digest = hashlib.sha256(f.read_bytes()).hexdigest()
            assert digest == f.with_suffix(".sha").read_text()
            return {
                "url": url,
                "sha": digest,
                "coin": c,
                "expiry": str(d),
                "kind": k,
                "name": name,
                "month": month,
            }
        except (requests.RequestException, AssertionError, IndexError) as exc:
            if n == 3:
                print(task, exc, flush=True)
                return None
            time.sleep(n + 1)


def main():
    orders = pd.read_csv(HERE / "orders.csv.gz")
    events = pd.read_csv(HERE / "events.csv.gz")
    z = orders[orders["mode"] == "normal"].merge(
        events[events.hour == 17][["rule", "day", "expiry"]],
        on=["rule", "day"],
        validate="one_to_one",
    )
    tasks = {}
    for r in z.itertuples():
        for day in [r.day, r.exit]:
            for k in ["delivery", "perp"]:
                tasks.setdefault(
                    (dt.date.fromisoformat(r.expiry), r.rule[:3], k, day[:7]), set()
                ).add(day)
    print(len(tasks), flush=True)
    with ThreadPoolExecutor(6) as pool:
        sources = list(pool.map(get, tasks))
    assert all(sources)
    rows = []
    for r, key in zip(sources, tasks, strict=True):
        f = CACHE / r["name"]
        with zipfile.ZipFile(f) as q:
            has_header = not q.open(q.namelist()[0]).read(1).isdigit()
        d = pd.read_csv(f, header=0 if has_header else None, usecols=[0, 5, 7, 9])
        d.columns = ["ms", "volume", "amount", "buy"]
        d["time"] = pd.to_datetime(d.ms, unit="ms")
        d = d[
            (d.time.dt.hour == 17)
            & (d.time.dt.normalize().isin(pd.to_datetime(list(tasks[key]))))
        ]
        rows.append(
            d.assign(coin=r["coin"], kind=r["kind"], expiry=r["expiry"]).drop(
                columns="ms"
            )
        )
    pd.concat(rows).to_csv(
        HERE / "minutes.csv.gz", index=False, compression={"method": "gzip", "mtime": 0}
    )
    (HERE / "minuteSources.json").write_text(json.dumps(sources, indent=1) + "\n")


if __name__ == "__main__":
    main()
