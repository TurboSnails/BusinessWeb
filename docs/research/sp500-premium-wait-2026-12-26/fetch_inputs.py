"""取数：五只场内标普 500 基金的日线（腾讯，不复权）与历史净值（天天基金）。公开接口，串行限速，不带个人信息。
用法：python3 -I fetch_inputs.py <输出目录>"""
import datetime as dt
import gzip
import hashlib
import json
import sys
import time
import urllib.request
from pathlib import Path

OUT = Path(sys.argv[1])
FUNDS = {"513500": ("sh", 2013), "161125": ("sz", 2016), "513650": ("sh", 2023), "159655": ("sz", 2022), "159612": ("sz", 2022)}
UA = "research-script"


def get(url, headers=None):
    for t in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA, **(headers or {})}), timeout=40) as r:
                return r.read()
        except Exception as e:  # noqa: BLE001
            print("retry", t, url[:90], e, flush=True)
            time.sleep(5 * (t + 1))
    raise SystemExit("failed " + url)


def prices(sym, first):
    rows = {}
    for y in range(first, 2027):
        d = json.loads(get(f"https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param={sym},day,{y}-01-01,{y}-12-31,640,"))["data"]
        for x in (d.get(sym) or {}).get("day", []) if isinstance(d, dict) else []:
            rows[x[0]] = [x[0], float(x[2]), float(x[5])]
        time.sleep(0.8)
    return [rows[k] for k in sorted(rows)]


def navs(code):
    base = "https://api.fund.eastmoney.com/f10/lsjz?fundCode=%s&pageIndex=%d&pageSize=20"
    hdr = {"Referer": "https://fundf10.eastmoney.com/"}
    first = json.loads(get(base % (code, 1), hdr))
    rows = []
    for p in range(1, (first["TotalCount"] + 19) // 20 + 1):
        d = first if p == 1 else json.loads(get(base % (code, p), hdr))
        rows += [[x["FSRQ"], float(x["DWJZ"]), float(x["LJJZ"] or 0)] for x in d["Data"]["LSJZList"] if x["DWJZ"]]
        time.sleep(0.35)
    return sorted(rows)


data = {}
for code, (ex, first) in FUNDS.items():
    data[code] = {"px": prices(ex + code, first), "nav": navs(code)}
    print(code, len(data[code]["px"]), len(data[code]["nav"]), data[code]["px"][0][0], data[code]["px"][-1][0], data[code]["nav"][-1][0], flush=True)
raw = json.dumps(data).encode()
(OUT / "inputs.json.gz").write_bytes(gzip.compress(raw, mtime=0))
(OUT / "inputs-manifest.json").write_text(json.dumps({
    "fetchedAt": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "sha256Uncompressed": hashlib.sha256(raw).hexdigest(),
    "sources": ["web.ifzq.gtimg.cn fqkline（不复权日线：日期、收盘、成交量手）", "api.fund.eastmoney.com lsjz（估值日、单位净值、累计净值）"],
    "rows": {c: {"px": len(v["px"]), "nav": len(v["nav"])} for c, v in data.items()}}, ensure_ascii=False, indent=1) + "\n")
