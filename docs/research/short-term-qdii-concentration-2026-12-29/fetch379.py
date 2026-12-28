"""Reuse L-365 notice/NAV collection. Preserve both mainland close sources."""

import hashlib
import json
import os
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "short-term-qdii-transfer-2026-12-28"))
os.environ["L365_CACHE"] = os.getenv("L379_CACHE", "/tmp/bw379/cache")
import fetch365 as lib

lib.HERE = HERE
FUNDS = {"513880": "华安日经225", "159866": "工银大和日经225"}


def quotes(c):
    symbol = ("sh" if c.startswith("5") else "sz") + c
    text, meta = lib.get(
        f"https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?symbol={symbol}&scale=240&ma=no&datalen=2000"
    )
    rows = [
        [x[k] for k in ["day", "open", "close", "high", "low", "volume"]]
        for x in json.loads(text)
        if "2022-01-01" <= x["day"] <= lib.END
    ]
    print(c, len(rows), rows[0][0], rows[-1][0], flush=True)
    sina = rows
    em = meta
    if c == "159866":
        sec = ("0." if symbol.startswith("sz") else "1.") + c
        url = f"https://push2his.eastmoney.com/api/qt/stock/kline/get?secid={sec}&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61&klt=101&fqt=0&beg=20220101&end=20261127&lmt=10000"
        file = lib.TMP / (c + "-em")
        if not file.exists():
            payload = subprocess.check_output(
                [
                    "curl",
                    "--compressed",
                    "-fsSL",
                    "--max-time",
                    "20",
                    "--retry",
                    "2",
                    "--retry-all-errors",
                    url,
                ]
            )
            assert json.loads(payload)["data"]["code"] == c
            file.write_bytes(payload)
        text = file.read_bytes()
        em = {"url": url, "sha256": hashlib.sha256(text).hexdigest()}
        data = json.loads(text)["data"]
        assert data["code"] == c
        rows = [v.split(",")[:7] for v in data["klines"]]
    link, actions = lib.fhsp(c)
    q = {}
    sources = []
    for y in [2022, 2024, 2026]:
        end = min(f"{y + 1}-12-31", lib.END)
        text, m = lib.get(
            f"https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param={symbol},day,{y}-01-01,{end},640,"
        )
        sources.append(m)
        for d, o, p, *_ in json.loads(text)["data"][symbol]["day"]:
            assert d not in q
            q[d] = [o, p, _[2]]
    print(c, len(q), actions, flush=True)
    return {
        "rows": rows,
        "meta": em,
        "sina": sina,
        "sinaMeta": meta,
        "name": FUNDS[c],
        "actions": actions,
        "link": link,
    }, {"rows": q, "meta": sources}


if __name__ == "__main__":
    lib.TMP.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(3) as pool:
        ev = {c: pool.submit(lib.evidence, c) for c in FUNDS}
        prices = {c: pool.submit(quotes, c) for c in FUNDS}
        lib.write("evidence", {c: f.result() for c, f in ev.items()})
        lib.write("prices", {c: f.result()[0] for c, f in prices.items()})
        lib.write("mirror", {c: f.result()[1] for c, f in prices.items()})
    import runpy

    import halts365

    runpy.run_path(halts365.__file__, run_name="__main__")
