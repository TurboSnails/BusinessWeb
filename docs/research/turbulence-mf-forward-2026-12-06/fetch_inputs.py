#!/usr/bin/env python3
"""L-138 输入：Yahoo v8 chart 日线复权收盘 → 每月最后一个交易日的复权收盘（不存日线，只存月末）。

品种：9 只 SPDR 板块 ETF（XLB XLE XLF XLI XLK XLP XLU XLV XLY，1998-12 上市）、SPY、BIL、DBMF、KMLM。
输出 inputs/etf_month_end.json 与 inputs/MANIFEST.json（SHA-256）。只取到最近一个已收完的月份（2026-11）。
用法：research-py/.venv/bin/python -I fetch_inputs.py
"""
from __future__ import annotations

import datetime as dt
import hashlib
import json
import ssl
import time
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = HERE / "inputs"
SECTORS = ["XLB", "XLE", "XLF", "XLI", "XLK", "XLP", "XLU", "XLV", "XLY"]
OTHERS = ["SPY", "BIL", "DBMF", "KMLM"]
LAST_MONTH = "2026-11"


def _ctx():
    try:
        import certifi
        return ssl.create_default_context(cafile=certifi.where())
    except ImportError:
        return ssl.create_default_context()


def chart(sym):
    p1 = int(dt.datetime(1998, 12, 1, tzinfo=dt.timezone.utc).timestamp())
    p2 = int(dt.datetime(2026, 12, 6, tzinfo=dt.timezone.utc).timestamp())
    url = f"https://query2.finance.yahoo.com/v8/finance/chart/{sym}?period1={p1}&period2={p2}&interval=1d&events=div"
    req = urllib.request.Request(url, headers={"user-agent": "Mozilla/5.0"})
    err = None
    for _ in range(3):
        try:
            with urllib.request.urlopen(req, timeout=30, context=_ctx()) as r:
                return json.loads(r.read())
        except Exception as e:  # noqa: BLE001
            err = e
            time.sleep(2)
    raise SystemExit(f"{sym}: {err}")


def month_end(body, sym):
    r = body["chart"]["result"][0]
    if r["meta"]["symbol"] != sym:
        raise SystemExit(f"{sym} 品种不符")
    off = r["meta"].get("gmtoffset", -18000)
    last = {}
    for t, a in zip(r["timestamp"], r["indicators"]["adjclose"][0]["adjclose"]):
        if a is None or a <= 0:
            continue
        d = dt.datetime.fromtimestamp(t + off, dt.timezone.utc).strftime("%Y-%m-%d")
        if d[:7] <= LAST_MONTH:
            last[d[:7]] = [d, a]
    return [last[m] for m in sorted(last)]


def main():
    OUT.mkdir(exist_ok=True)
    data = {"source": "Yahoo Finance v8 chart，interval=1d，adjclose（含分红复权），每月最后一个交易日",
            "fetchedAt": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"), "lastMonth": LAST_MONTH,
            "sectors": SECTORS, "series": {}}
    for s in SECTORS + OTHERS:
        data["series"][s] = month_end(chart(s), s)
        print(s, data["series"][s][0], len(data["series"][s]))
    p = OUT / "etf_month_end.json"
    p.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n")
    man = {"etf_month_end.json": hashlib.sha256(p.read_bytes()).hexdigest()}
    (OUT / "MANIFEST.json").write_text(json.dumps(man, indent=2) + "\n")


if __name__ == "__main__":
    main()
