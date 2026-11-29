#!/usr/bin/env python3
"""L-085 取数：iShares TIPS Bond ETF（TIP）月末复权收盘价（Yahoo Finance 公开接口），只给探索格子 X12 用。

用法：research-py/.venv/bin/python -I docs/research/defensive-sleeve-us-2026-11-30/fetch_tip.py
输出：inputs/tip_monthly.json（[月份, 月末复权收盘] 列表，2003-12 起至 2026-10）。请求里不带任何个人信息。
"""
import json
import subprocess
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
URL = ("https://query1.finance.yahoo.com/v8/finance/chart/TIP?period1=1070000000&period2=1795000000"
       "&interval=1d&events=div%2Csplit&includeAdjustedClose=true")
js = json.loads(subprocess.run(["curl", "-s", "-m", "60", "-A", "Mozilla/5.0", URL], check=True, capture_output=True).stdout)
res = js["chart"]["result"][0]
ts = res["timestamp"]
adj = res["indicators"]["adjclose"][0]["adjclose"]
last = {}
for t, a in zip(ts, adj):
    if a is None:
        continue
    d = datetime.fromtimestamp(t, tz=timezone.utc).strftime("%Y-%m-%d")
    last[d[:7]] = (d, a)
rows = [[m, round(last[m][1], 6), last[m][0]] for m in sorted(last) if "2003-12" <= m <= "2026-10"]
out = {"source": "Yahoo Finance chart API, TIP 日线 adjclose（含分红再投资），取每月最后一个交易日",
       "fetched": datetime.now(timezone.utc).strftime("%Y-%m-%d"), "rows": rows}
(HERE / "inputs/tip_monthly.json").write_text(json.dumps(out, ensure_ascii=False, indent=0) + "\n")
print(len(rows), rows[0], rows[-1])
