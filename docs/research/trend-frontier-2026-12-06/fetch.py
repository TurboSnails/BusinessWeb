#!/usr/bin/env python3
"""L-131 取数：ETH 日线（Coin Metrics 社区 PriceUSD 2015-08 起；Binance ETHUSDT 2017-08 起，仅作交叉核对）。

原始响应写入 inputs/，并在 inputs/SOURCES.json 记 URL、时间、SHA-256。BTC 用仓库内
docs/research/recent-health-2026-11-30/inputs/bitstamp_btcusd_daily.json（L-039 同源 Bitstamp）。
用法：python3 docs/research/trend-frontier-2026-12-06/fetch.py
"""
import datetime as dt
import hashlib
import json
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
INP = HERE / "inputs"
INP.mkdir(exist_ok=True)
UA = {"User-Agent": "research-client"}


def get(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60).read()


def main():
    src = {}
    u = ("https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?assets=eth&metrics=PriceUSD"
         "&frequency=1d&start_time=2015-08-01&end_time=2026-12-05&page_size=10000&paging_from=start")
    b = get(u)
    (INP / "cm_eth_raw.json").write_bytes(b)
    src["cm_eth_raw.json"] = {"url": u, "sha256": hashlib.sha256(b).hexdigest()}
    rows, start = [], 1501545600000
    while True:
        u = f"https://data-api.binance.vision/api/v3/klines?symbol=ETHUSDT&interval=1d&limit=1000&startTime={start}"
        part = json.loads(get(u))
        if not part:
            break
        rows += part
        start = part[-1][0] + 86400000
        if len(part) < 1000:
            break
    b = json.dumps(rows).encode()
    (INP / "binance_ethusdt_1d_raw.json").write_bytes(b)
    src["binance_ethusdt_1d_raw.json"] = {"url": "https://data-api.binance.vision/api/v3/klines?symbol=ETHUSDT&interval=1d (分页)",
                                          "sha256": hashlib.sha256(b).hexdigest(), "rows": len(rows)}
    src["fetchedAt"] = dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")
    (INP / "SOURCES.json").write_text(json.dumps(src, ensure_ascii=False, indent=1))
    print(json.dumps(src, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
