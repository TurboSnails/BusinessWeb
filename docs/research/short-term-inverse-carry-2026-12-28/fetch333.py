"""Freeze public five-minute transaction summaries, hourly marks and individual payments."""

import csv
import gzip
import hashlib
import io
import json
import time
import zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pandas as pd
import requests

HERE = Path(__file__).resolve().parent
OLD = HERE.parent / "short-term-funding-2026-12-27"
CACHE = Path("/tmp/bw333/months")
ROOT = "https://data.binance.vision/data/"
API = "https://dapi.binance.com/dapi/v1/"
FACE = {"BTC": 100, "ETH": 10}
MONTHS = pd.period_range("2020-09", "2026-11", freq="M")
MINUTES = {60 * h + i for i in (-5, 0, 5, 10, 15, 30) for h in (17, 18)}
SOURCE = {
    (q["coin"], q["month"]): q
    for q in json.loads((OLD / "sources.json").read_text())
    if q["kind"] == "spot"
}


def download(url):
    for n in range(5):
        try:
            r = requests.get(url, timeout=32)
            r.raise_for_status()
            return r.content
        except requests.RequestException:
            if n == 4:
                raise
            time.sleep(n + 1)


def package(task):
    c, m, k = task
    sym = c + ("USDT" if k == "spot" else "USD_PERP")
    step = "1h" if k == "mark" else "5m"
    kind = {
        "spot": "spot/monthly/klines",
        "perp": "futures/cm/monthly/klines",
        "mark": "futures/cm/monthly/markPriceKlines",
    }[k]
    url = f"{ROOT}{kind}/{sym}/{step}/{sym}-{step}-{m}.zip"
    filename = f"{c}-{m}-{k}.zip"
    p = CACHE / filename
    if k == "spot":
        legacy = Path("/tmp/bw300/months") / filename
        if legacy.exists():
            p = legacy
        assert url == SOURCE[c, m]["url"]
    if not p.exists():
        body = download(url)
        token = download(url + ".CHECKSUM").decode().split()[0]
        assert hashlib.sha256(body).hexdigest() == token
        p.write_bytes(body)
        p.with_suffix(".sha").write_text(token)
    sha = hashlib.sha256(p.read_bytes()).hexdigest()
    assert sha == p.with_suffix(".sha").read_text().strip()
    if k == "spot":
        assert sha == SOURCE[c, m]["sha"]
    return {"coin": c, "month": m, "kind": k, "url": url, "sha": sha}, p


def rates(c):
    symbol = c + "USD_PERP"
    out = []
    for m in MONTHS[::6]:
        start = m.start_time
        end = min((m + 6).start_time, (MONTHS[-1] + 1).start_time)
        url = f"{API}fundingRate?symbol={symbol}&startTime={start.value // 1000000}&endTime={end.value // 1000000 - 1}&limit=1000"
        p = CACHE / f"{c}-{m}-rate.json"
        if not p.exists():
            p.write_bytes(download(url))
        body = p.read_bytes()
        data = json.loads(body)
        assert 0 < len(data) < 1000 and all(r["symbol"] == symbol for r in data)
        out.append({"url": url, "sha": hashlib.sha256(body).hexdigest(), "rows": data})
    return out


def extract(rec, p, writer):
    with zipfile.ZipFile(p) as z:
        assert len(z.namelist()) == 1
        rows = csv.reader(
            io.TextIOWrapper(z.open(z.namelist()[0]), encoding="utf-8-sig")
        )
        n = 0
        for row in rows:
            if not row or not row[0].isdigit():
                continue
            n += 1
            ms = int(row[0])
            if ms >= 10**14:
                assert ms % 1000 == 0
                ms //= 1000
            if rec["kind"] == "mark":
                writer.writerow([rec["coin"], "mark", ms, *row[1:4]])
            elif (ms // 60000) % 1440 in MINUTES:
                writer.writerow([rec["coin"], rec["kind"], ms, row[5], row[7], row[8]])
        rec["rows"] = n


def main():
    CACHE.mkdir(exist_ok=True, parents=True)
    info = json.loads(download(API + "exchangeInfo"))
    specs = [
        {
            k: r[k]
            for k in (
                "symbol",
                "contractSize",
                "marginAsset",
                "quoteAsset",
                "onboardDate",
            )
        }
        for r in info["symbols"]
        if r["symbol"] in ("BTCUSD_PERP", "ETHUSD_PERP")
    ]
    assert {r["marginAsset"]: r["contractSize"] for r in specs} == FACE
    with ThreadPoolExecutor(6) as pool:
        jobs = [
            (c, str(m), k)
            for m in MONTHS
            for c in FACE
            for k in ("perp", "mark", "spot")
        ]
        items = [pool.submit(package, j) for j in jobs]
        funding = [rates(c) for c in FACE]
        (HERE / "rates.json.gz").write_bytes(
            gzip.compress(json.dumps(funding, separators=(",", ":")).encode(), mtime=0)
        )
        print(
            "rates", sum(len(p["rows"]) for group in funding for p in group), flush=True
        )
        src = []
        buf = io.StringIO()
        writer = csv.writer(buf, lineterminator="\n")
        for n, item in enumerate(items, 1):
            r, p = item.result()
            extract(r, p, writer)
            src.append(r)
            if n % 50 == 0:
                print(n, r["month"], flush=True)
    (HERE / "bars.csv.gz").write_bytes(gzip.compress(buf.getvalue().encode(), mtime=0))
    (HERE / "sources.json").write_text(
        json.dumps({"specs": specs, "files": src}, indent=2) + "\n"
    )


if __name__ == "__main__":
    main()
