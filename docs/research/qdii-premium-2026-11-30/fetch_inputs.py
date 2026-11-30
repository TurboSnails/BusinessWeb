"""L-112 取数（SPEC 冻结前运行；只取数，不算任何做法的收益）。
用法：<research-py venv python> fetch_inputs.py <输出目录>
输出 <输出目录>/inputs.json.gz 与 inputs-manifest.json（URL、取数时间、行数、起止、SHA-256）。
取数方式沿用 L-102 / L-106（docs/research/cn-us-allocation-2026-11-30/fetch_inputs.py）：
东财场内日线（不复权，复用 L-102 快照；本次东财 K 线接口拒绝连接，另取腾讯日线核对 / 补 513100）与天天基金历史净值接口；另取同一接口里的每日申购 / 赎回状态（SGZT / SHZT）、
分红送配（FHSP）与基金公告标题（JJGG）。公开接口，无密钥，通用 User-Agent，不带个人信息，串行限速。"""
import datetime as dt
import gzip
import hashlib
import json
import os
import re
import ssl
import sys
import time
import urllib.request
from pathlib import Path

import certifi

OUT = sys.argv[1]
UA = "Mozilla/5.0"
CTX = ssl.create_default_context(cafile=certifi.where())
man, data = {}, {}


def now():
    return dt.datetime.now(dt.UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def get(url, headers=None, tries=5, wait=6):
    h = {"User-Agent": UA, **(headers or {})}
    for t in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=h), timeout=40, context=CTX) as r:
                return r.read()
        except Exception as e:  # noqa: BLE001
            print("retry", t, url[:90], e, flush=True)
            time.sleep(wait * (t + 1))
    raise SystemExit("failed " + url)


def keep(key, rows, url, note=""):
    raw = json.dumps(rows, ensure_ascii=False).encode()
    data[key] = rows
    first = rows[0][0] if rows and isinstance(rows[0], list) else None
    last = rows[-1][0] if rows and isinstance(rows[-1], list) else None
    man[key] = {"url": url, "fetched_at": now(), "rows": len(rows), "first": first, "last": last,
                "sha256_rows": hashlib.sha256(raw).hexdigest(), "note": note}
    print(key, len(rows), first, last, flush=True)


def em_nav(code):
    """列：估值日、单位净值、累计净值、申购状态、赎回状态、分红送配文字。"""
    base = "https://api.fund.eastmoney.com/f10/lsjz?fundCode=%s&pageIndex=%d&pageSize=20"
    hdr = {"Referer": "https://fundf10.eastmoney.com/"}
    first = json.loads(get(base % (code, 1), hdr))
    pages = (first["TotalCount"] + 19) // 20
    rows = []
    for p in range(1, pages + 1):
        d = first if p == 1 else json.loads(get(base % (code, p), hdr))
        for x in d["Data"]["LSJZList"]:
            if x["DWJZ"]:
                rows.append([x["FSRQ"], float(x["DWJZ"]), float(x["LJJZ"]) if x["LJJZ"] else None,
                             x.get("SGZT") or "", x.get("SHZT") or "", x.get("FHSP") or ""])
        time.sleep(0.35)
    rows.sort()
    return rows, base % (code, 0)


def em_notices(code):
    base = "https://api.fund.eastmoney.com/f10/JJGG?fundcode=%s&pageIndex=%d&pageSize=100&type=0"
    hdr = {"Referer": "https://fundf10.eastmoney.com/"}
    first = json.loads(get(base % (code, 1), hdr))
    n = first.get("TotalCount") or len(first["Data"])
    rows = []
    for p in range(1, (n + 99) // 100 + 1):
        d = first if p == 1 else json.loads(get(base % (code, p), hdr))
        for x in d["Data"] or []:
            rows.append([x["PUBLISHDATEDesc"], x["TITLE"], x["ID"]])
        time.sleep(0.5)
    rows.sort()
    return rows, base % (code, 0)


def em_fee_text(code):
    url = "https://fundf10.eastmoney.com/jjfl_%s.html" % code
    t = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", get(url).decode("utf-8", "ignore"))).replace("&nbsp;", "")
    out = {}
    for k in ("运作费用", "申购费率", "赎回费率"):
        i = t.find(k)
        out[k] = t[i:i + 420] if i >= 0 else None
    return out, url


# 1) 场内日线（不复权收盘）
#    东财 push2his 本次取数时连续拒绝连接（2026-11-30），改为：
#    a) 513500 主序列复用 L-102 冻结快照里的东财日线 em_513500_px（校验 SHA-256）；
#    b) 腾讯日线（不复权，按年分段）取 513500 与 513100；513500 腾讯序列只用于和东财逐日核对，513100 以腾讯为主序列。
L102 = Path(__file__).resolve().parent.parent / "cn-us-allocation-2026-11-30" / "inputs.json.gz"
blob102 = gzip.open(L102).read()
d102 = json.loads(blob102)
keep("px_513500_em", [[r[0], r[1]] for r in d102["em_513500_px"]],
     "repo:docs/research/cn-us-allocation-2026-11-30/inputs.json.gz#em_513500_px sha256(uncompressed)=" + hashlib.sha256(blob102).hexdigest(),
     "东财场内收盘（不复权），L-102 快照（2026-11-30 取数；最后一行 2026-11-30 可能为盘中价，不使用）")


def qq_kline(sym):
    rows = {}
    for y in range(2013, 2027):
        url = "https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=%s,day,%d-01-01,%d-12-31,640," % (sym, y, y)
        d = json.loads(get(url))["data"][sym]
        for x in d.get("day", []):
            rows[x[0]] = [x[0], float(x[2]), float(x[5])]
        time.sleep(0.8)
    return [rows[k] for k in sorted(rows)], url.replace(str(y), "{Y}")


for sym, note in (("sh513500", "博时标普500ETF 腾讯日线（不复权收盘、成交量手），只用于核对东财"),
                  ("sh513100", "国泰纳斯达克100ETF 腾讯日线（不复权收盘、成交量手），旁证主序列")):
    rows, url = qq_kline(sym)
    keep("px_" + sym[2:] + "_qq", rows, url, note)
    time.sleep(2)

# 2) 天天基金净值 + 每日申购状态 + 分红送配
for code, note in (("513500", "博时标普500ETF 净值（场内 ETF 本身）"),
                   ("050025", "博时标普500ETF联接A（主分析场外）"),
                   ("513100", "国泰纳斯达克100ETF 净值（旁证）"),
                   ("160213", "国泰纳斯达克100指数（QDII-LOF，场外按净值申购的旁证；不是 513100 的联接基金）")):
    rows, url = em_nav(code)
    keep("nav_" + code, rows, url, note + "；列：估值日、单位净值、累计净值、申购状态、赎回状态、分红送配")
    time.sleep(2)

# 3) 公告标题（核对暂停 / 限制大额申购区间）
for code in ("050025", "513500", "160213"):
    rows, url = em_notices(code)
    keep("notice_" + code, rows, url, "公告日期、标题、公告 ID（全部类型）")
    time.sleep(2)

# 4) 费率页文字（申购 / 赎回费率表）
fees = {}
for code in ("050025", "160213"):
    txt, url = em_fee_text(code)
    fees[code] = {"url": url, **txt}
    time.sleep(2)
data["fee_text"] = fees
man["fee_text"] = {"fetched_at": now(), "note": "天天基金费率页文字摘录"}

os.makedirs(OUT, exist_ok=True)
blob = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode()
with gzip.GzipFile(os.path.join(OUT, "inputs.json.gz"), "wb", mtime=0) as f:
    f.write(blob)
man["_file"] = {"inputs.json.gz_sha256_uncompressed": hashlib.sha256(blob).hexdigest(), "written_at": now()}
json.dump(man, open(os.path.join(OUT, "inputs-manifest.json"), "w"), ensure_ascii=False, indent=1)
print("done")
