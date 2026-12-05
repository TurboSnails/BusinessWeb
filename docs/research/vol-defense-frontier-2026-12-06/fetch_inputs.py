#!/usr/bin/env python3
"""L-132 输入快照（不计算任何收益）。

- ETF（只作描述段）：USMV、SPLV、SPY 的 Yahoo 公共 chart 接口复权日线（通用 UA；本机 Python 证书链缺失，2026-12-06 实际用 curl -A "Mozilla/5.0" 下载同一 URL），写 inputs/raw/*.json。
- 纳斯达克综合指数（探索 X1）：把 data-raw/market-radar/ixic.json（Yahoo ^IXIC 价格指数日收盘，1971-02 起，
  站内每日更新）冻结成月末收盘快照 inputs/ixic_month_end.json（只取到 2026-10 的完整月份）。
- 其余输入全部来自 L-077 统一月末口径 modules.load()（自带 SHA 核对）。

用法：python -I fetch_inputs.py [--no-download]   → inputs/MANIFEST.json
"""
import hashlib
import json
import sys
import time
import urllib.request
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
RAW = HERE / "inputs" / "raw"
URL = "https://query1.finance.yahoo.com/v8/finance/chart/{s}?period1=0&period2=1800000000&interval=1d&events=div"
ETFS = ["USMV", "SPLV", "SPY"]
IXIC = ROOT / "data-raw/market-radar/ixic.json"
IXIC_END = "2026-10"


def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def main(download=True):
    RAW.mkdir(parents=True, exist_ok=True)
    man = {}
    for s in ETFS:
        p = RAW / f"{s}_yahoo_chart.json"
        if download:
            req = urllib.request.Request(URL.format(s=s), headers={"User-Agent": "Mozilla/5.0"})
            p.write_bytes(urllib.request.urlopen(req, timeout=60).read())
            time.sleep(1)
        man[f"raw/{p.name}"] = sha(p)
    snap = HERE / "inputs" / "ixic_month_end.json"
    if download or not snap.exists():
        rows = json.loads(IXIC.read_text())
        last = {}
        for d, c in rows:
            if d[:7] <= IXIC_END:
                last[d[:7]] = [d, c]
        snap.write_text(json.dumps({"source": "data-raw/market-radar/ixic.json（Yahoo ^IXIC 价格指数，不含股息）",
                                    "read_sha256": sha(IXIC), "end": IXIC_END,
                                    "rows": [last[m] for m in sorted(last)]}, ensure_ascii=False) + "\n")
    man["ixic_month_end.json"] = sha(snap)
    man["downloaded"] = "2026-12-06"
    man["source"] = URL
    (HERE / "inputs" / "MANIFEST.json").write_text(json.dumps(man, indent=2, ensure_ascii=False) + "\n")
    print(json.dumps(man, indent=1))


if __name__ == "__main__":
    main(download="--no-download" not in sys.argv)
