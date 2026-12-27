"""Official monthly data for 22 USD-M quarters. Retain only signal and trade windows."""

import calendar
import datetime as dt
import hashlib
import json
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import requests

HERE = Path(__file__).resolve().parent
CACHE = Path("/tmp/bw337/zip")
ROOT = "https://data.binance.vision/data/"


def calendar_days():
    for y in range(2021, 2027):
        for m in (3, 6, 9, 12):
            if (y, m) > (2026, 9):
                return
            end = dt.date(y, m, calendar.monthrange(y, m)[1])
            yield end - dt.timedelta(days=(end.weekday() - 4) % 7)


def get(task):
    d, c, k, month = task
    sym = c + "USDT" + ("" if k == "perp" else d.strftime("_%y%m%d"))
    span = "1h" if k == "mark" else "5m"
    folder = "futures/um"
    kind = "markPriceKlines" if k == "mark" else "klines"
    name = f"{sym}-{span}-{month}.zip"
    url = f"{ROOT}{folder}/monthly/{kind}/{sym}/{span}/{name}"
    f = CACHE / name
    if k == "perp":
        old = Path("/tmp/bw300/months") / f"{c}-{month}-perp.zip"
        if old.exists() and old.with_suffix(".sha").exists():
            f.write_bytes(old.read_bytes())
            f.with_suffix(".sha").write_bytes(old.with_suffix(".sha").read_bytes())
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
    CACHE.mkdir(exist_ok=True, parents=True)
    tasks = [
        (d, c, k, f"{d.year}-{m:02d}")
        for d in calendar_days()
        if d.month != 3 or d.year != 2021
        for c in ("BTC", "ETH")
        for m in range(d.month - 2, d.month + 1)
        for k in ("delivery", "mark", "perp")
    ]
    with ThreadPoolExecutor(6) as pool:
        items = list(pool.map(get, tasks))
    print(len(items), sum(x is None for x in items), flush=True)
    assert all(items)
    (HERE / "sources.json").write_text(json.dumps(items, indent=1) + "\n")


if __name__ == "__main__":
    main()
