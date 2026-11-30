#!/usr/bin/env python3
"""L-089 取数：Yahoo Finance 公开 chart 接口的日线复权收盘（adjclose，含分红再投资），取每月最后一个交易日。

用法：research-py/.venv/bin/python -I docs/research/canary-taa-2026-11-30/fetch.py
输出：inputs/yahoo_monthly.json（每个代码：[月份, 月末复权收盘, 该月最后交易日] 列表，截至 2026-10）。
请求不带任何个人信息（通用 User-Agent）。ETF 上市前用指数共同基金代理，代理表见 SPEC 第 1 节。
"""
import json
import subprocess
import time
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
LAST = "2026-10"
TICKERS = [
    # ETF（canary / 各原文资产）
    "SPY", "QQQ", "IWM", "VGK", "EWJ", "VWO", "VEA", "EFA", "EEM", "VEU", "VNQ", "DBC", "GSG", "GLD",
    "TLT", "IEF", "SHY", "LQD", "HYG", "BND", "AGG", "TIP",
    # 2007 年以前的代理（Vanguard / PIMCO 指数型共同基金，复权含分红）
    "VFINX", "NAESX", "VEURX", "VPACX", "VEIEX", "VTMGX", "VGTSX", "VGSIX", "PCRIX",
    "VUSTX", "VFITX", "VFISX", "VWESX", "VWEHX", "VBMFX", "VIPSX",
    # 纳斯达克 100 价格指数（QQQ 上市前，只有价格，不含股息）
    "^NDX",
]


def fetch(tk):
    url = (f"https://query1.finance.yahoo.com/v8/finance/chart/{tk.replace('^', '%5E')}?period1=0&period2=1795000000"
           "&interval=1d&events=div%2Csplit&includeAdjustedClose=true")
    raw = subprocess.run(["curl", "-s", "-m", "90", "-A", "Mozilla/5.0", url], check=True, capture_output=True).stdout
    res = json.loads(raw)["chart"]["result"][0]
    ts = res["timestamp"]
    ind = res["indicators"]
    adj = ind["adjclose"][0]["adjclose"] if "adjclose" in ind else ind["quote"][0]["close"]
    last = {}
    for t, a in zip(ts, adj):
        if a is None:
            continue
        d = datetime.fromtimestamp(t, tz=timezone.utc).strftime("%Y-%m-%d")
        last[d[:7]] = (d, a)
    first_day = datetime.fromtimestamp(ts[0], tz=timezone.utc).strftime("%Y-%m-%d")
    rows = [[m, round(last[m][1], 8), last[m][0]] for m in sorted(last) if m <= LAST]
    return {"firstTrade": first_day, "rows": rows}


out = {"source": "Yahoo Finance chart API v8，日线 adjclose（^NDX 为 close），取每月最后一个交易日",
       "fetched": datetime.now(timezone.utc).strftime("%Y-%m-%d"), "last": LAST, "series": {}}
for tk in TICKERS:
    for attempt in range(3):
        try:
            out["series"][tk] = fetch(tk)
            break
        except Exception as e:  # noqa: BLE001
            if attempt == 2:
                raise SystemExit(f"{tk} 取数失败：{e}")
            time.sleep(3)
    s = out["series"][tk]
    print(tk, s["firstTrade"], s["rows"][0][0], s["rows"][-1][0], len(s["rows"]))
    time.sleep(0.5)
(HERE / "inputs/yahoo_monthly.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")) + "\n")
