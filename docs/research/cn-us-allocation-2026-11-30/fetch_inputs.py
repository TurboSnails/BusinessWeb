"""L-102 取数（预注册冻结前运行；只取数、只做单序列数据质量核对，不算任何候选与对照的收益）。
用法：<research-py venv python> fetch_inputs.py <输出目录>
输出 <输出目录>/inputs.json.gz（全部原始序列，按来源分键）与 inputs-manifest.json（URL、取数时间、行数、起止、SHA-256）。
公开接口，无密钥、不带个人信息，串行限速。不读 factorlab 锁箱。"""
import csv
import datetime as dt
import gzip
import hashlib
import json
import os
import ssl
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

import certifi

OUT = sys.argv[1]
UA = "Mozilla/5.0"
ROOT_MAIN = Path("/Users/hassan/WorkSpace/workspace/gupiaoWS/BusinessWeb")
man, data = {}, {}
CTX = ssl.create_default_context(cafile=certifi.where())


def now():
    return dt.datetime.now(dt.UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def get(url, headers=None, tries=5, wait=8):
    h = {"User-Agent": UA, **(headers or {})}
    for t in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=h), timeout=60, context=CTX) as r:
                return r.read()
        except Exception as e:  # noqa: BLE001
            print("retry", t, url[:90], e, flush=True)
            time.sleep(wait * (t + 1))
    raise SystemExit("failed " + url)


def keep(key, rows, url, note=""):
    raw = json.dumps(rows, ensure_ascii=False).encode()
    data[key] = rows
    man[key] = {"url": url, "fetched_at": now(), "rows": len(rows), "first": rows[0][0] if rows else None,
                "last": rows[-1][0] if rows else None, "sha256_rows": hashlib.sha256(raw).hexdigest(), "note": note}
    print(key, len(rows), man[key]["first"], man[key]["last"], flush=True)


def csindex(code):
    url = "https://www.csindex.com.cn/csindex-home/perf/index-perf?indexCode=%s&startDate=20000101&endDate=20261130" % code
    d = json.loads(get(url, {"Accept": "application/json"}))["data"]
    rows = [[x["tradeDate"][:4] + "-" + x["tradeDate"][4:6] + "-" + x["tradeDate"][6:], float(x["close"]), x.get("peg")]
            for x in d]
    return [r for r in rows if r[0] != "2000-01-01"], url  # 第一行是 2000-01-01 占位


def fred(sid):
    url = "https://fred.stlouisfed.org/graph/fredgraph.csv?id=" + sid
    lines = get(url).decode().strip().splitlines()[1:]
    return [[ln.split(",")[0], float(ln.split(",")[1])] for ln in lines if ln.split(",")[1] not in (".", "")], url


def yahoo(sym):
    url = ("https://query1.finance.yahoo.com/v8/finance/chart/%s?period1=567993600&period2=1796083200&interval=1d"
           % urllib.parse.quote(sym))
    r = json.loads(get(url))["chart"]["result"][0]
    ts, cl = r["timestamp"], r["indicators"]["quote"][0]["close"]
    gmt = r["meta"]["gmtoffset"]
    rows = [[dt.datetime.fromtimestamp(t + gmt, dt.UTC).strftime("%Y-%m-%d"), c] for t, c in zip(ts, cl) if c is not None]
    return rows, url


def em_kline(secid, fqt=0):
    url = ("https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=%s&klt=101&fqt=%d&beg=19000101&end=20500101"
           "&fields1=f1,f2,f3&fields2=f51,f53" % (secid, fqt))
    k = json.loads(get(url, {"Referer": "https://quote.eastmoney.com/"}))["data"]["klines"]
    return [[x.split(",")[0], float(x.split(",")[1])] for x in k], url


def em_nav(code):
    base = "https://api.fund.eastmoney.com/f10/lsjz?fundCode=%s&pageIndex=%d&pageSize=20"
    hdr = {"Referer": "https://fundf10.eastmoney.com/"}
    first = json.loads(get(base % (code, 1), hdr))
    n = first["TotalCount"]
    pages = (n + 19) // 20
    rows = []
    for p in range(1, pages + 1):
        d = first if p == 1 else json.loads(get(base % (code, p), hdr))
        for x in d["Data"]["LSJZList"]:
            if x["DWJZ"]:
                rows.append([x["FSRQ"], float(x["DWJZ"]), float(x["LJJZ"]) if x["LJJZ"] else None])
        time.sleep(0.4)
    rows.sort()
    return rows, base % (code, 0)


# 1) 中证官网：沪深 300 全收益 / 价格（peg = 中证官网滚动 PE，2011-06 起，只作核对）
for code, note in [("H00300", "沪深300全收益（人民币）——A 股腿"),
                   ("000300", "沪深300价格；peg 列为中证官网滚动PE（核对乐咕）")]:
    rows, url = csindex(code)
    keep("csi_" + code.lower(), rows, url, note)
    time.sleep(2)

# 2) 乐咕乐股（AkShare 1.20.70）沪深 300 市盈率 / 市净率（月末）
import akshare as ak  # noqa: E402

pe = ak.stock_index_pe_lg(symbol="沪深300")
rows = [[str(r["日期"])[:10], float(r["滚动市盈率"]), float(r["静态市盈率"])] for _, r in pe.iterrows()]
keep("lg_pe_csi300", rows, "akshare.stock_index_pe_lg(symbol='沪深300')", "列：日期、滚动市盈率(TTM)、静态市盈率；指数价格列丢弃")
time.sleep(3)
pb = ak.stock_index_pb_lg(symbol="沪深300")
rows = [[str(r["日期"])[:10], float(r["市净率"])] for _, r in pb.iterrows()]
keep("lg_pb_csi300", rows, "akshare.stock_index_pb_lg(symbol='沪深300')", "列：日期、市净率；探索")

# 3) Yahoo：标普 500 全收益（美元）与价格指数（PE 分子用月末收盘）
for sym, note in [("^SP500TR", "标普500全收益（美元，1988 起）——美股腿"), ("^GSPC", "标普500价格——PE 分子（月末收盘）")]:
    rows, url = yahoo(sym)
    keep("yh_" + sym.strip("^").lower(), rows, url, note)
    time.sleep(3)

# 4) 席勒 ie_data（仓库已入库 data-raw/sp500-backtest/shiller.csv，月度 P 月均价、D、E 为 12 个月滚动，2026-06 止）
p = ROOT_MAIN / "data-raw/sp500-backtest/shiller.csv"
rows = []
for r in csv.DictReader(open(p)):
    rows.append([r["date"], float(r["P"]), float(r["D"]) if r["D"] else None, float(r["E"]) if r["E"] else None,
                 float(r["CPI"]) if r["CPI"] else None])
keep("shiller", rows, "repo:data-raw/sp500-backtest/shiller.csv sha256=" + hashlib.sha256(p.read_bytes()).hexdigest(),
     "列：月、P（月均价）、D、E（12 个月滚动，季度线性插值）、CPI；E 的发布滞后见 SPEC 第 2 节")

# 5) FRED：人民币 / 美元；中国 3 个月银行间利率（人民币现金，只用于夏普）
rows, url = fred("DEXCHUS")
keep("fred_dexchus", rows, url, "日度，月末取当月最后一个有值日")
time.sleep(2)
rows, url = fred("IR3TIB01CNM156N")
keep("fred_ir3tib01cnm156n", rows, url, "月度（月初日期标记当月），年化 %；缺月沿用上月")

# 6) 执行报告项：513500 博时标普 500 ETF 场内收盘价（不复权）与单位净值、累计净值（东财）
rows, url = em_kline("1.513500", 0)
keep("em_513500_px", rows, url, "场内收盘价（不复权）")
time.sleep(2)
rows, url = em_nav("513500")
keep("em_513500_nav", rows, url, "列：日期、单位净值、累计净值")

os.makedirs(OUT, exist_ok=True)
blob = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode()
with gzip.GzipFile(os.path.join(OUT, "inputs.json.gz"), "wb", mtime=0) as f:
    f.write(blob)
man["_file"] = {"inputs.json.gz_sha256_uncompressed": hashlib.sha256(blob).hexdigest(), "written_at": now()}
json.dump(man, open(os.path.join(OUT, "inputs-manifest.json"), "w"), ensure_ascii=False, indent=1)
print("done")
