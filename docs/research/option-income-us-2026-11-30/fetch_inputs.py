#!/usr/bin/env python3
"""L-091 输入下载：CBOE 卖期权基准指数（官网免费历史）+ 期权收入 ETF（Yahoo 公共接口，只作描述）。

只下载与登记（URL、下载时间、sha256、字节数），不计算任何收益类统计。
用法（仓库根目录）：python3 -I docs/research/option-income-us-2026-11-30/fetch_inputs.py [--no-download]

来源：
1. CBOE 现行日线文件 cdn.cboe.com/api/global/us_indices/daily_prices/{T}_History.csv
   （PUT 2007-01 起连续、BXM 2002-03 起、BXMD / CNDR / CMBO 1986-06 起、CLL 2008-08 起）。
2. CBOE 旧站「Select Indexes – Month-end Closing Values, June 1986 – June 2019」与
   「Fourteen Select Indexes – Daily Closing Values, 1986 – 2019-07-26」两份总表，及 PUT 1986–2006 日线表；
   旧站已下线，取 Wayback Machine 原样快照（id_ 前缀 = 不改写内容）。
3. Yahoo ^SP500TR（标普 500 含息，2019-07 以后接总表的 SPTR 列）与 JEPI / QYLD / XYLD / SPY 复权日线（PUTW 已退市，Yahoo 返回 404）。
请求只带通用 UA，不含任何个人信息。
"""
import hashlib
import json
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
RAW = HERE / "inputs" / "raw"
CDN = "https://cdn.cboe.com/api/global/us_indices/daily_prices/{t}_History.csv"
CDN_T = ["PUT", "BXM", "BXMD", "CNDR", "CMBO", "CLL", "BXY"]
WAYBACK = {
    "cboe_monthend_1986_2019.xls": "http://web.archive.org/web/20201112035512id_/http://www.cboe.com/micro/buywrite/monthendpricehistory.xls",
    "cboe_daily_1986_2019.xls": "http://web.archive.org/web/20200522024601id_/http://www.cboe.com/micro/buywrite/dailypricehistory.xls",
    "cboe_PUT_daily_1986_2006.xls": "http://web.archive.org/web/20200215085901id_/http://cboe.com/micro/put/PUT_86-06.xls",
}
YAHOO = "https://query1.finance.yahoo.com/v8/finance/chart/{s}?period1=0&period2=1800000000&interval=1d&events=div"
YAHOO_S = {"SP500TR": "%5ESP500TR", "JEPI": "JEPI", "QYLD": "QYLD", "XYLD": "XYLD", "SPY": "SPY"}


def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def get(url, dest):
    subprocess.run(["curl", "-sSfL", "--http1.1", "-A", "Mozilla/5.0", "-o", str(dest), url], check=True)


def main(download=True):
    RAW.mkdir(parents=True, exist_ok=True)
    jobs = [(f"{t}_History.csv", CDN.format(t=t)) for t in CDN_T] + list(WAYBACK.items())
    jobs += [(f"{k}_yahoo_chart.json", YAHOO.format(s=v)) for k, v in YAHOO_S.items()]
    man_p = HERE / "inputs" / "MANIFEST.json"
    old = json.loads(man_p.read_text()) if man_p.exists() else {}
    man = {}
    for name, url in jobs:
        p = RAW / name
        if download:
            get(url, p)
            ts = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        else:
            ts = old.get(name, {}).get("downloaded_utc", "")
        man[name] = {"url": url, "downloaded_utc": ts, "sha256": sha(p), "bytes": p.stat().st_size}
        print(f"{name:34s} {man[name]['bytes']:>9d} {man[name]['sha256'][:12]}")
    man_p.write_text(json.dumps(man, indent=2, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    main(download="--no-download" not in sys.argv)
