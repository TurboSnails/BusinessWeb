#!/usr/bin/env python3
"""L-094 取数：Yahoo 公开日线（复权收盘），只用于美股「ETF 实盘近似」补充表（L-086 前推口径：SPY / BIL / DBMF / KMLM）。

输出 inputs/yahoo_month_end.json：每只 ETF 的月末复权收盘（当月最后一个交易日），以及取数时间与原始响应 SHA-256。
不含任何个人信息；User-Agent 用通用名。
用法：python3 docs/research/recent-health-2026-11-30/fetch_etf.py
"""
import hashlib
import json
import time
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
TICKERS = ["SPY", "BIL", "DBMF", "KMLM"]
P1 = int(datetime(2019, 1, 1, tzinfo=timezone.utc).timestamp())
P2 = int(datetime(2026, 11, 30, 23, 59, tzinfo=timezone.utc).timestamp())


def get(t):
    url = (f"https://query1.finance.yahoo.com/v8/finance/chart/{t}?period1={P1}&period2={P2}"
           "&interval=1d&events=div%2Csplit&includeAdjustedClose=true")
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (research-client)"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read()


out = {"source": "Yahoo Finance chart API v8（日线，adjclose）",
       "fetchedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
       "rawSha256": {}, "monthEnd": {}, "lastDate": {}}
for t in TICKERS:
    raw = get(t)
    out["rawSha256"][t] = hashlib.sha256(raw).hexdigest()
    res = json.loads(raw)["chart"]["result"][0]
    adj = res["indicators"]["adjclose"][0]["adjclose"]
    me = {}
    for s, a in zip(res["timestamp"], adj):
        if a is None:
            continue
        d = datetime.fromtimestamp(s, tz=timezone.utc).strftime("%Y-%m-%d")
        me[d[:7]] = (d, round(float(a), 6))
    out["monthEnd"][t] = {m: v[1] for m, v in sorted(me.items())}
    out["lastDate"][t] = max(v[0] for v in me.values())
    time.sleep(1)
(HERE / "inputs/yahoo_month_end.json").write_text(json.dumps(out, ensure_ascii=False, indent=1))
print(json.dumps(out["lastDate"]))
