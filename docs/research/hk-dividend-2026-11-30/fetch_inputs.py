"""L-098 取数（预注册冻结前运行；只取数、只做单序列数据质量核对，不算任何候选与对照的相对收益）。
用法：python3 -I fetch_inputs.py <输出目录>
输出 <输出目录>/inputs.json.gz（全部原始序列，按来源分键）与 inputs-manifest.json（URL、取数时间、行数、起止、SHA-256）。
公开接口，无密钥、不带个人信息，串行限速。
恒指价格、盈富 2800 分红、港元 HIBOR 直接复用 L-083 已提交的快照 docs/research/hk-timing-2026-11-30/inputs.json.gz
（run.py 校验其 SHA-256），这里不重复取。"""
import json, os, sys, time, gzip, hashlib, datetime as dt, urllib.request, urllib.parse

OUT = sys.argv[1]
UA = "Mozilla/5.0"
man, data = {}, {}


def now():
    return dt.datetime.now(dt.UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def get(url, headers=None, tries=5, wait=10):
    h = {"User-Agent": UA, **(headers or {})}
    for t in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=h), timeout=60) as r:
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
    url = ("https://www.csindex.com.cn/csindex-home/perf/index-perf?indexCode=%s&startDate=20000101&endDate=20261130" % code)
    d = json.loads(get(url, {"Accept": "application/json"}))["data"]
    rows = [[x["tradeDate"][:4] + "-" + x["tradeDate"][4:6] + "-" + x["tradeDate"][6:], float(x["close"])] for x in d]
    # 接口第一行是占位的 2000-01-01（等于基点值），去掉
    rows = [r for r in rows if r[0] != "2000-01-01"]
    return rows, url


def em_kline(secid, klt=101, fqt=0):
    url = ("https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=%s&klt=%d&fqt=%d&beg=19000101&end=20500101"
           "&fields1=f1,f2,f3&fields2=f51,f53" % (secid, klt, fqt))
    k = json.loads(get(url, {"Referer": "https://quote.eastmoney.com/"}))["data"]["klines"]
    return [[x.split(",")[0], float(x.split(",")[1])] for x in k], url


def yahoo_daily(sym):
    url = ("https://query1.finance.yahoo.com/v8/finance/chart/%s?period1=0&period2=1800000000&interval=1d&events=div%%7Csplit"
           % urllib.parse.quote(sym))
    r = json.loads(get(url, {"Accept": "application/json"}))["chart"]["result"][0]
    tz = r["meta"].get("gmtoffset", 28800)
    rows = []
    for t, c in zip(r["timestamp"], r["indicators"]["quote"][0]["close"]):
        if c is None:
            continue
        rows.append([dt.datetime.fromtimestamp(t + tz, dt.UTC).strftime("%Y-%m-%d"), round(c, 4)])
    divs = sorted([[dt.datetime.fromtimestamp(int(k) + tz, dt.UTC).strftime("%Y-%m-%d"), v["amount"]]
                   for k, v in (r.get("events") or {}).get("dividends", {}).items()])
    return rows, divs, url


# 1) 中证港股通高股息投资指数（港元）全收益 H20914 / 价格 930914；人民币全收益 H20915；高息精选全收益 H20839 / 价格 930839
for code, note in [("H20914", "中证港股通高股息投资全收益指数（港元计价），C1 主数据；基日 2014-11-14，发布 2016-11-25"),
                   ("930914", "同上价格指数，只用于拆出股息部分"),
                   ("H20915", "人民币计价全收益，报告项（内地投资者视角）"),
                   ("H20839", "中证港股通高股息精选全收益，探索"),
                   ("930839", "中证港股通高股息精选价格，探索")]:
    rows, url = csindex(code); keep("csi_" + code.lower(), rows, url, note); time.sleep(2)

# 2) 恒生高股息率指数（价格，东财，2007-06-29 基日；发布 2012-12-10）
rows, url = em_kline("124.HSHDYI"); keep("em_hshdyi_daily", rows, url, "恒生高股息率指数价格（不含息），报告项：2007 年起长历史、发布前后分开"); time.sleep(2)

# 3) 3110 恒生高股息率 ETF、2800 盈富基金：东财不复权 / 后复权（加法）日线，推出每单位分红
for sec, tag in [("116.03110", "3110"), ("116.02800", "2800")]:
    for fq in (0, 2):
        rows, url = em_kline(sec, 101, fq)
        keep("em_%s_fqt%d" % (tag, fq), rows, url, "fqt0 不复权收盘；fqt2 后复权（加法），只用于推出分红"); time.sleep(3)

# 4) Yahoo 3110.HK、2800.HK 日收盘与分红（核对东财）
for sym in ("3110.HK", "2800.HK"):
    rows, divs, url = yahoo_daily(sym)
    keep("yahoo_%s_daily" % sym.split(".")[0], rows, url, "收盘价（核对用）")
    keep("yahoo_%s_divs" % sym.split(".")[0], divs, url, "Yahoo 分红事件（核对用）"); time.sleep(3)

os.makedirs(OUT, exist_ok=True)
blob = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode()
with gzip.GzipFile(os.path.join(OUT, "inputs.json.gz"), "wb", mtime=0) as f:
    f.write(blob)
man["_file"] = {"inputs.json.gz_sha256_uncompressed": hashlib.sha256(blob).hexdigest(), "written_at": now()}
man["_reused"] = {"path": "docs/research/hk-timing-2026-11-30/inputs.json.gz",
                  "keys": ["yahoo_hsi_daily", "em_2800_fqt0", "em_2800_fqt2", "em_hsigtri_daily", "hkma_hibor_month_end", "fred_tb3ms"],
                  "note": "L-083 快照（已提交），恒指价格 + 盈富分红 = 恒指含息近似；HSIGTRI 2019-08 起核对；1 个月 HIBOR 作港元现金"}
man["_factsheet"] = {"source": "https://www.hsi.com.hk/static/uploads/contents/en/dl_centre/factsheets/hshdyie.pdf（2026-10 版，2026-11-30 下载）",
                     "launch_date": "2012-12-10", "base_date": "2007-06-29", "base": 1000,
                     "as_of": "2026-10-30", "HSHDYI": 1241.66, "HSHDYI_TRI": 3903.72, "dividend_yield_pct": 6.87,
                     "note": "总收益指数官网只给月报水平，不提供免费历史序列；只作 2007-06 至 2026-10 全期总收益锚点（报告项）"}
json.dump(man, open(os.path.join(OUT, "inputs-manifest.json"), "w"), ensure_ascii=False, indent=1)
print("done")
