"""L-083 取数（预注册冻结前运行；只取数、只计数，不算任何候选收益）。
用法：python3 -I fetch_inputs.py <输出目录>
输出 <输出目录>/inputs.json.gz（全部原始序列，按来源分键）与 inputs-manifest.json（URL、取数时间、行数、起止、SHA-256）。
公开接口，无密钥、不带个人信息，串行限速。"""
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
        except Exception as e:
            print("retry", t, url[:90], e, flush=True)
            time.sleep(wait * (t + 1))
    raise SystemExit("failed " + url)


def keep(key, rows, url, note=""):
    raw = json.dumps(rows, ensure_ascii=False).encode()
    data[key] = rows
    man[key] = {"url": url, "fetched_at": now(), "rows": len(rows), "first": rows[0][0] if rows else None,
                "last": rows[-1][0] if rows else None, "sha256_rows": hashlib.sha256(raw).hexdigest(), "note": note}
    print(key, len(rows), man[key]["first"], man[key]["last"], flush=True)


def yahoo_daily(sym):
    url = ("https://query1.finance.yahoo.com/v8/finance/chart/%s?period1=0&period2=1800000000&interval=1d&events=div%%7Csplit"
           % urllib.parse.quote(sym))
    r = json.loads(get(url, {"Accept": "application/json"}))["chart"]["result"][0]
    tz = r["meta"].get("gmtoffset", 28800)
    rows = []
    for t, c in zip(r["timestamp"], r["indicators"]["quote"][0]["close"]):
        if c is None:
            continue
        d = dt.datetime.fromtimestamp(t + tz, dt.UTC).strftime("%Y-%m-%d")
        rows.append([d, round(c, 4)])
    return rows, url


def em_kline(secid, klt, fqt=0, beg="19000101"):
    url = ("https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=%s&klt=%d&fqt=%d&beg=%s&end=20500101"
           "&fields1=f1,f2,f3&fields2=f51,f53" % (secid, klt, fqt, beg))
    k = json.loads(get(url, {"Referer": "https://quote.eastmoney.com/"}))["data"]["klines"]
    return [[x.split(",")[0], float(x.split(",")[1])] for x in k], url


# 1) 恒生指数日线（Yahoo，1986-12-31 起）——主数据
rows, url = yahoo_daily("^HSI"); keep("yahoo_hsi_daily", rows, url, "收盘价，价格指数，不含息"); time.sleep(2)
# 2) 恒生国企指数日线（Yahoo）——探索
rows, url = yahoo_daily("^HSCE"); keep("yahoo_hsce_daily", rows, url, "收盘价，价格指数，不含息"); time.sleep(2)
# 3) 东财恒指月线（1990-05 起）——核对 Yahoo
rows, url = em_kline("100.HSI", 103); keep("em_hsi_monthly", rows, url, "月末收盘，核对用"); time.sleep(2)
# 4) 东财恒指含息总收益指数 GTR（2019-08 起）——核对股息近似
rows, url = em_kline("124.HSIGTRI", 101); keep("em_hsigtri_daily", rows, url, "恒生指数（总收益，GTR），核对用"); time.sleep(2)
# 5) 盈富基金 2800 不复权 / 后复权日线（推出每单位分红）
for fq in (0, 2):
    rows, url = em_kline("116.02800", 101, fq); keep("em_2800_fqt%d" % fq, rows, url, "fqt0 不复权；fqt2 后复权（加法），只用于推出分红"); time.sleep(3)
# 6) 恒生 AH 股溢价指数 HSAHP 日线（东财，2006 起）——探索
rows, url = em_kline("100.HSAHP", 101); keep("em_hsahp_daily", rows, url, "探索用"); time.sleep(2)
# 7) 港金管局月末银行同业拆息（1996-07 起）
base = "https://api.hkma.gov.hk/public/market-data-and-statistics/monthly-statistical-bulletin/er-ir/hk-interbank-ir-endperiod"
q = urllib.parse.urlencode({"pagesize": 1000, "offset": 0, "sortby": "end_of_month", "sortorder": "asc"})
rr = json.loads(get(base + "?" + q, {"User-Agent": "research-script/0.1"}))["result"]["records"]
keep("hkma_hibor_month_end", [[r["end_of_month"], r["ir_1m"], r["ir_3m"], r["ir_overnight"]] for r in rr], base + "?" + q,
     "列：月份, 1 个月, 3 个月, 隔夜（年化 %）"); time.sleep(2)
# 8) 港金管局每日银行体系流动性（总结余、HIBOR、基本利率，2002 起）——探索
base = "https://api.hkma.gov.hk/public/market-data-and-statistics/daily-monetary-statistics/daily-figures-interbank-liquidity"
recs, off = [], 0
while True:
    q = urllib.parse.urlencode({"pagesize": 1000, "offset": off, "sortby": "end_of_date", "sortorder": "asc"})
    rr = json.loads(get(base + "?" + q, {"User-Agent": "research-script/0.1"}))["result"]["records"]
    recs += [[r["end_of_date"], r.get("closing_balance"), r.get("hibor_fixing_1m"), r.get("disc_win_base_rate"), r.get("hibor_overnight")] for r in rr]
    if len(rr) < 1000:
        break
    off += 1000; time.sleep(1.5)
keep("hkma_daily_liquidity", recs, base + "?sortby=end_of_date&sortorder=asc&pagesize=1000&offset={0,1000,…}",
     "列：日期, 总结余收市（亿港元）, 1 个月 HIBOR 定价, 基本利率, 隔夜 HIBOR")
# 9) FRED 美国 3 个月国库券（1996-07 前的港元现金代用，联系汇率 1983-10 起）与联邦基金目标利率（探索）
for sid in ("TB3MS", "DFEDTAR", "DFEDTARU"):
    url = "https://fred.stlouisfed.org/graph/fredgraph.csv?id=" + sid
    lines = get(url).decode().strip().splitlines()[1:]
    rows = [[l.split(",")[0], float(l.split(",")[1])] for l in lines if l.split(",")[1] not in (".", "")]
    keep("fred_" + sid.lower(), rows, url); time.sleep(2)

os.makedirs(OUT, exist_ok=True)
blob = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode()
with gzip.GzipFile(os.path.join(OUT, "inputs.json.gz"), "wb", mtime=0) as f:
    f.write(blob)
man["_file"] = {"inputs.json.gz_sha256_uncompressed": hashlib.sha256(blob).hexdigest(), "written_at": now()}
json.dump(man, open(os.path.join(OUT, "inputs-manifest.json"), "w"), ensure_ascii=False, indent=1)
print("done")
