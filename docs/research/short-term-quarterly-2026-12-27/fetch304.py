"""Official monthly data for 23 USD-M delivery months. Retain only signal and trade windows."""

import calendar
import csv
import datetime as dt
import gzip
import hashlib
import io
import json
import time
import zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import requests

HERE = Path(__file__).resolve().parent
CACHE = Path("/tmp/bw304/zip")
ROOT = "https://data.binance.vision/data/"


def calendar_days():
    for y in range(2021, 2027):
        for m in (3, 6, 9, 12):
            if (y, m) > (2026, 9):
                return
            end = dt.date(y, m, calendar.monthrange(y, m)[1])
            yield end - dt.timedelta(days=(end.weekday() - 4) % 7)


def get(task):
    d, c, k = task
    sym = c + "USDT" + ("" if k == "spot" else d.strftime("_%y%m%d"))
    span = "1h" if k == "mark" else "1m"
    folder = "spot" if k == "spot" else "futures/um"
    kind = "markPriceKlines" if k == "mark" else "klines"
    name = f"{sym}-{span}-{d:%Y-%m}.zip"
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
            }
        except (requests.RequestException, AssertionError, IndexError) as exc:
            if n == 3:
                print(task, exc, flush=True)
                return None
            time.sleep(n + 1)


def main():
    CACHE.mkdir(exist_ok=True, parents=True)
    tasks = [
        (d, c, k)
        for d in calendar_days()
        for c in ("BTC", "ETH")
        for k in ("delivery", "spot", "mark")
    ]
    with ThreadPoolExecutor(6) as pool:
        items = list(pool.map(get, tasks))
    print(len(items), sum(x is None for x in items), flush=True)
    assert all(items)
    archive(items)


def archive(items):
    buf = io.StringIO()
    w = csv.writer(buf, lineterminator="\n")
    w.writerow(
        [
            "coin",
            "expiry",
            "kind",
            "days",
            "minute",
            "high",
            "low",
            "volume",
            "amount",
            "buyVolume",
            "buyAmount",
        ]
    )
    for src in items:
        n = 0
        expiry = dt.date.fromisoformat(src["expiry"])
        day0 = (expiry - dt.date(1970, 1, 1)).days
        with zipfile.ZipFile(CACHE / src["name"]) as z:
            assert len(z.namelist()) == 1
            for row in csv.reader(
                io.TextIOWrapper(z.open(z.namelist()[0]), encoding="utf-8-sig")
            ):
                if not row or not row[0].isdigit():
                    continue
                ms = int(row[0])
                if ms >= 10**14:
                    ms //= 1000
                assert ms % 60000 == 0
                day, m = divmod(ms // 60000, 1440)
                h = day0 - day
                if src["kind"] == "mark":
                    if not 0 <= h <= 10:
                        continue
                elif h not in (0, 5, 10) or not 320 <= m < 480:
                    continue
                w.writerow(
                    [
                        src["coin"],
                        expiry,
                        src["kind"],
                        h,
                        m,
                        row[2],
                        row[3],
                        row[5],
                        row[7],
                        row[9],
                        row[10],
                    ]
                )
                n += 1
        src["kept"] = n
    (HERE / "windows.csv.gz").write_bytes(
        gzip.compress(buf.getvalue().encode(), mtime=0)
    )
    (HERE / "sources.json").write_text(json.dumps(items, indent=2) + "\n")


if __name__ == "__main__":
    main()
