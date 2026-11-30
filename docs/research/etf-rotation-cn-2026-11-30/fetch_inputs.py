"""L-092 取数（预注册冻结前运行；只取数、只计数，不算任何候选或对照收益）。
用法：python3 -I fetch_inputs.py <输出目录> [原始响应缓存目录]
输出 <输出目录>/inputs.json.gz（全部原始序列，按来源分键）与 inputs-manifest.json（URL、取数时间、行数、起止、SHA-256）。
公开免费接口，无密钥，请求头只有通用 User-Agent / Referer，不带任何个人信息；串行限速。"""
import json, os, sys, time, gzip, hashlib, datetime as dt, urllib.request, urllib.parse

OUT = sys.argv[1]
CACHE = sys.argv[2] if len(sys.argv) > 2 else None  # 原始响应缓存（只留本机；中证接口限流时可续跑）
UA = "Mozilla/5.0"
man, data = {}, {}


def now():
    return dt.datetime.now(dt.UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def get(url, headers=None, tries=6, wait=10):
    cpath = None
    if CACHE:
        os.makedirs(CACHE, exist_ok=True)
        cpath = os.path.join(CACHE, hashlib.sha256(url.encode()).hexdigest()[:24])
        if os.path.exists(cpath):
            return open(cpath, "rb").read()
    h = {"User-Agent": UA, **(headers or {})}
    for t in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=h), timeout=60) as r:
                b = r.read()
            if cpath:
                open(cpath, "wb").write(b)
            return b
        except Exception as e:  # noqa: BLE001
            print("retry", t, url[:100], e, flush=True)
            time.sleep(180 if "403" in str(e) else wait * (t + 1))  # 中证 403 限流：停 3 分钟
    raise SystemExit("failed " + url)


def keep(key, rows, url, note=""):
    raw = json.dumps(rows, ensure_ascii=False).encode()
    data[key] = rows
    man[key] = {"url": url, "fetched_at": now(), "rows": len(rows), "first": rows[0][0] if rows else None,
                "last": rows[-1][0] if rows else None, "sha256_rows": hashlib.sha256(raw).hexdigest(), "note": note}
    print(key, len(rows), man[key]["first"], man[key]["last"], flush=True)


def em_kline(secid, fqt=0):
    url = ("https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=%s&klt=101&fqt=%d&beg=19000101&end=20500101"
           "&fields1=f1,f2,f3&fields2=f51,f53" % (secid, fqt))
    k = json.loads(get(url, {"Referer": "https://quote.eastmoney.com/"}))["data"]["klines"]
    return [[x.split(",")[0], float(x.split(",")[1])] for x in k], url


def csi_daily(code):
    """中证官网日线，按约 4 年分段；起始日选周末（接口在 tradeDate = startDate 处多一行假行，按此剔除）。"""
    starts = ["20041128", "20081228", "20121230", "20161225", "20201227", "20241229"]
    ends = ["20090105", "20130105", "20170105", "20210105", "20250105", "20261130"]
    rows = {}
    urls = []
    for s, e in zip(starts, ends):
        url = ("https://www.csindex.com.cn/csindex-home/perf/index-perf?indexCode=%s&startDate=%s&endDate=%s" % (code, s, e))
        urls.append(url)
        j = json.loads(get(url))
        for r in j.get("data") or []:
            d = r["tradeDate"]
            if d == s or r.get("close") in (None, 0):
                continue
            iso = "%s-%s-%s" % (d[:4], d[4:6], d[6:])
            if iso in rows and abs(rows[iso] - float(r["close"])) > 1e-9:
                raise SystemExit("CSI overlap mismatch %s %s" % (code, iso))
            rows[iso] = float(r["close"])
        time.sleep(8)
    return [[d, rows[d]] for d in sorted(rows)], " | ".join(urls)


def yahoo_daily(sym, events=False):
    url = ("https://query1.finance.yahoo.com/v8/finance/chart/%s?period1=0&period2=1800000000&interval=1d%s"
           % (urllib.parse.quote(sym), "&events=div" if events else ""))
    r = json.loads(get(url, {"Accept": "application/json"}))["chart"]["result"][0]
    tz = r["meta"].get("gmtoffset", -18000)
    rows = []
    for t, c in zip(r["timestamp"], r["indicators"]["quote"][0]["close"]):
        if c is None:
            continue
        rows.append([dt.datetime.fromtimestamp(t + tz, dt.UTC).strftime("%Y-%m-%d"), round(c, 6)])
    divs = []
    for v in (r.get("events") or {}).get("dividends", {}).values():
        divs.append([dt.datetime.fromtimestamp(v["date"] + tz, dt.UTC).strftime("%Y-%m-%d"), v["amount"]])
    divs.sort()
    return rows, divs, url


def em_fund_nav(code):
    recs, page, total = [], 1, None
    base = "https://api.fund.eastmoney.com/f10/lsjz?fundCode=%s&pageIndex=%d&pageSize=20"
    while True:
        j = json.loads(get(base % (code, page), {"Referer": "https://fundf10.eastmoney.com/"}))
        total = j["TotalCount"]
        lst = j["Data"]["LSJZList"]
        recs += [[x["FSRQ"], float(x["DWJZ"]) if x["DWJZ"] else None, float(x["LJJZ"]) if x["LJJZ"] else None,
                  x.get("SGZT") or "", x.get("SHZT") or ""] for x in lst]
        if len(recs) >= total or not lst:
            break
        page += 1
        time.sleep(1.2)
    recs.sort()
    return recs, base.replace("%s", code).replace("%d", "{1..%d}" % page)


# 1) 中证官网：沪深 300 全收益、中证 500 全收益、沪深 300 价格、中证红利（朋友择时比值）、中证货币基金（现金）
for code, note in [("H00300", "沪深300全收益（对照 H、候选资产）"), ("H00905", "中证500全收益（2011-06 前代理创业板位置）"),
                   ("000300", "沪深300价格（朋友择时比值分子）"), ("000922", "中证红利价格（朋友择时比值分母）"),
                   ("H11025", "中证货币基金指数（现金收益、夏普无风险利率）")]:
    rows, url = csi_daily(code)
    keep("csi_" + code, rows, url, note)

# 2) 东财：创业板R（全收益）、创业板指（价格，核对）、上证国债指数、上海金交所 Au99.99
for secid, key, note in [("0.399606", "em_399606", "创业板R 全收益（2010-06-01 起）"),
                         ("0.399006", "em_399006", "创业板指价格（核对）"),
                         ("1.000012", "em_000012", "上证国债指数（国债腿代理，2003 起）"),
                         ("118.AU9999", "em_au9999", "上海黄金交易所 Au99.99 现货收盘（元/克，黄金腿代理，2004 起）")]:
    rows, url = em_kline(secid, 0)
    keep(key, rows, url, note)
    time.sleep(2.5)

# 3) 东财：实际 ETF 日线（不复权 fqt0 与后复权 fqt2）——可交易版本、代理误差、溢价
for secid in ["1.510300", "0.159915", "1.513100", "0.159941", "1.518880", "1.511010", "1.511880", "1.510500"]:
    for fq in (0, 2):
        rows, url = em_kline(secid, fq)
        keep("em_etf_%s_fqt%d" % (secid.split(".")[1], fq), rows, url, "ETF 收盘；fqt0 不复权，fqt2 后复权")
        time.sleep(2.5)

# 4) Yahoo：纳斯达克 100 价格指数（美东日期）与 QQQ 分红（用来近似全收益）
rows, _, url = yahoo_daily("^NDX")
keep("yahoo_ndx", rows, url, "纳斯达克100 价格指数收盘，美东日期")
time.sleep(2)
rows, divs, url = yahoo_daily("QQQ", events=True)
keep("yahoo_qqq_close", rows, url, "QQQ 不复权收盘（只用于把分红换成股息率）")
keep("yahoo_qqq_div", divs, url, "QQQ 每股分红，除息日（美东）")
time.sleep(2)

# 5) FRED：美元兑人民币（纽约中午买入价，美国日期）
url = "https://fred.stlouisfed.org/graph/fredgraph.csv?id=DEXCHUS"
lines = get(url).decode().strip().splitlines()[1:]
keep("fred_dexchus", [[l.split(",")[0], float(l.split(",")[1])] for l in lines if l.split(",")[1] not in (".", "")], url,
     "人民币/美元")

# 6) 东财基金净值：纳指 ETF 513100 单位净值与申购状态（溢价、QDII 额度）
recs, url = em_fund_nav("513100")
keep("em_nav_513100", recs, url, "列：净值日期, 单位净值, 累计净值, 申购状态, 赎回状态（状态为东财记录的该日状态）")

os.makedirs(OUT, exist_ok=True)
blob = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode()
with gzip.GzipFile(os.path.join(OUT, "inputs.json.gz"), "wb", mtime=0) as f:
    f.write(blob)
man["_file"] = {"inputs.json.gz_sha256_uncompressed": hashlib.sha256(blob).hexdigest(), "written_at": now()}
json.dump(man, open(os.path.join(OUT, "inputs-manifest.json"), "w"), ensure_ascii=False, indent=1)
print("done")
