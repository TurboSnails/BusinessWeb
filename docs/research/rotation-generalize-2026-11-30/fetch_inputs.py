"""L-099 取数（预注册冻结前运行；只取数、只计数，不算任何资产或组合的收益）。
用法（worktree 根目录）：python3 -I docs/research/rotation-generalize-2026-11-30/fetch_inputs.py <输出目录> [原始响应缓存目录]
输出 <输出目录>/inputs.json.gz 与 inputs-manifest.json（URL、取数时间、行数、起止、SHA-256）。

来源：
 1) 原样复制 L-092 冻结快照（etf-rotation-cn-2026-11-30/inputs.json.gz）里的 10 个键：沪深 300 全收益、中证 500 全收益、
    中证货币基金、创业板R、上证国债指数、Au99.99、^NDX、QQQ 收盘与分红、DEXCHUS——保证 L-092 原池逐位可复现；
 2) 原样复制 L-083 冻结快照（hk-timing-2026-11-30/inputs.json.gz）的 HKMA 每日 1 个月 HIBOR 定价（港股池探索的现金）；
 3) 新取：中证官网 13 个全收益指数；东财港股 ETF 不复权 / 后复权日线；Yahoo 美国 ETF 复权收盘与 ^SP500TR；
    FRED DEXHKUS、DTB3；东财 A 股 ETF 上市首日（机械选池 C2 的依据）。
公开免费接口，无密钥，请求头只有通用 User-Agent / Referer，不带任何个人信息；串行限速。"""
import json, os, sys, time, gzip, hashlib, datetime as dt, urllib.request, urllib.parse

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = sys.argv[1]
CACHE = sys.argv[2] if len(sys.argv) > 2 else None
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
            time.sleep(180 if "403" in str(e) else wait * (t + 1))
    raise SystemExit("failed " + url)


def keep(key, rows, url, note=""):
    raw = json.dumps(rows, ensure_ascii=False).encode()
    data[key] = rows
    man[key] = {"url": url, "fetched_at": now(), "rows": len(rows), "first": rows[0][0] if rows else None,
                "last": rows[-1][0] if rows else None, "sha256_rows": hashlib.sha256(raw).hexdigest(), "note": note}
    print(key, len(rows), man[key]["first"], man[key]["last"], flush=True)


def csi_daily(code):
    """中证官网日线，一次取全段；接口在 tradeDate = startDate 处多一行假行，起始日选周末并剔除。"""
    s, e = "20041128", "20261130"
    url = "https://www.csindex.com.cn/csindex-home/perf/index-perf?indexCode=%s&startDate=%s&endDate=%s" % (code, s, e)
    j = json.loads(get(url))
    rows = {}
    for r in j.get("data") or []:
        d = r["tradeDate"]
        if d == s or r.get("close") in (None, 0):
            continue
        rows["%s-%s-%s" % (d[:4], d[4:6], d[6:])] = float(r["close"])
    return [[d, rows[d]] for d in sorted(rows)], url


def em_kline(secid, fqt=0):
    url = ("https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=%s&klt=101&fqt=%d&beg=19000101&end=20500101"
           "&fields1=f1,f2,f3&fields2=f51,f53" % (secid, fqt))
    j = json.loads(get(url, {"Referer": "https://quote.eastmoney.com/"}))["data"]
    return [[x.split(",")[0], float(x.split(",")[1])] for x in j["klines"]], url, j.get("name")


def yahoo(sym):
    url = ("https://query1.finance.yahoo.com/v8/finance/chart/%s?period1=0&period2=1800000000&interval=1d&events=div"
           % urllib.parse.quote(sym))
    r = json.loads(get(url, {"Accept": "application/json"}))["chart"]["result"][0]
    tz = r["meta"].get("gmtoffset", -18000)
    q = r["indicators"]["quote"][0]["close"]
    adj = (r["indicators"].get("adjclose") or [{}])[0].get("adjclose") or [None] * len(q)
    rows = []
    for t, c, a in zip(r["timestamp"], q, adj):
        if c is None:
            continue
        rows.append([dt.datetime.fromtimestamp(t + tz, dt.UTC).strftime("%Y-%m-%d"), round(c, 6),
                     None if a is None else round(a, 6)])
    # 去掉同一日期重复行（保留最后一行）
    ded = {}
    for x in rows:
        ded[x[0]] = x
    return [ded[k] for k in sorted(ded)], url


# 1) 复制 L-092 冻结快照
l092 = os.path.join(HERE, "..", "etf-rotation-cn-2026-11-30")
src = json.loads(gzip.open(os.path.join(l092, "inputs.json.gz")).read())
src_man = json.load(open(os.path.join(l092, "inputs-manifest.json")))
for k in ["csi_H00300", "csi_H00905", "csi_H11025", "em_399606", "em_000012", "em_au9999", "yahoo_ndx",
          "yahoo_qqq_close", "yahoo_qqq_div", "fred_dexchus"]:
    data[k] = src[k]
    man[k] = dict(src_man[k]); man[k]["note"] = "复制自 L-092 冻结快照：" + (src_man[k].get("note") or "")
    print("copy", k, len(src[k]))

# 2) 复制 L-083 冻结快照的 HKMA 每日数据
l083 = os.path.join(HERE, "..", "hk-timing-2026-11-30")
src2 = json.loads(gzip.open(os.path.join(l083, "inputs.json.gz")).read())
src2_man = json.load(open(os.path.join(l083, "inputs-manifest.json")))
data["hkma_daily_liquidity"] = src2["hkma_daily_liquidity"]
man["hkma_daily_liquidity"] = dict(src2_man["hkma_daily_liquidity"])
man["hkma_daily_liquidity"]["note"] = "复制自 L-083 冻结快照。列：日期, 总结余收市, 1 个月 HIBOR 定价, 基本利率, 隔夜 HIBOR（年化 %）"

# 3a) 中证官网全收益指数
for code, note in [("H00016", "上证50全收益（C2 宽基腿；随机池全集）"), ("H00852", "中证1000全收益（随机池全集）"),
                   ("H00922", "中证红利全收益（随机池全集）")] + \
                  [("H%05d" % c, "中证全指一级行业全收益（行业池探索、随机池全集）") for c in range(986, 996)]:
    rows, url = csi_daily(code)
    keep("csi_" + code, rows, url, note)
    time.sleep(8)

# 3b) 东财港股 ETF（fqt0 不复权、fqt2 后复权加法，用来推出每份分红）
for sec, tag, note in [("116.02800", "2800", "盈富基金（恒指）：C2 跨境腿代理"), ("116.02828", "2828", "恒生中国企业 ETF：探索 / 随机池"),
                       ("116.03110", "3110", "恒生高股息率 ETF：港股池探索"), ("116.02840", "2840", "SPDR 金 ETF（港元）：港股池探索"),
                       ("116.03033", "3033", "恒生科技 ETF：港股池探索（2020 起）")]:
    for fq in (0, 2):
        rows, url, _ = em_kline(sec, fq)
        keep("em_hk_%s_fqt%d" % (tag, fq), rows, url, note + "；fqt%d" % fq)
        time.sleep(2.5)

# 3c) 东财 A 股 ETF 上市首日（只记首个交易日与名称，不存价格）
lst = []
for sec in ["1.510050", "1.510180", "0.159901", "0.159902", "1.510880", "1.510300", "0.159919", "1.510900", "0.159920",
            "1.513100", "1.513500", "1.513030", "1.518880", "1.518800", "0.159934", "0.159937", "1.511010", "1.511220"]:
    rows, url, name = em_kline(sec, 0)
    lst.append([rows[0][0], sec, name])
    time.sleep(1.5)
lst.sort()
keep("em_etf_listing", lst, "https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=<各代码>&klt=101&fqt=0",
     "列：首个交易日, secid, 东财名称（只用于 C2 机械选池的上市先后）")

# 3d) Yahoo：美国 ETF 复权收盘（列：日期, 收盘, 复权收盘）与指数
for sym, note in [("SPY", "C1 美国大盘"), ("QQQ", "C1 美国成长（纳指 100）"), ("EFA", "C1 海外发达股票"), ("GLD", "C1 黄金"),
                  ("IEF", "C1 避险腿 7–10 年国债"), ("TLT", "探索：长期国债"), ("SHY", "探索：1–3 年国债"), ("IWM", "探索：小盘"),
                  ("^SP500TR", "标普 500 全收益指数（随机池全集：人民币标普）"), ("^HSI", "恒指价格（核对）"), ("^HSCE", "国企指数价格（核对）")]:
    rows, url = yahoo(sym)
    keep("yahoo_" + sym.replace("^", "idx_"), rows, url, note + "；列：日期, 收盘, 复权收盘（美东 / 本地日期）")
    time.sleep(2)

# 3e) FRED
for sid, note in [("DEXHKUS", "港元/美元（纽约中午买入价）"), ("DTB3", "3 个月国库券二级市场收益率（%，C1 夏普的无风险利率）")]:
    url = "https://fred.stlouisfed.org/graph/fredgraph.csv?id=%s" % sid
    lines = get(url).decode().strip().splitlines()[1:]
    keep("fred_" + sid.lower(), [[l.split(",")[0], float(l.split(",")[1])] for l in lines if l.split(",")[1] not in (".", "")], url, note)

os.makedirs(OUT, exist_ok=True)
blob = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode()
with gzip.GzipFile(os.path.join(OUT, "inputs.json.gz"), "wb", mtime=0) as f:
    f.write(blob)
man["_file"] = {"inputs.json.gz_sha256_uncompressed": hashlib.sha256(blob).hexdigest(), "written_at": now()}
json.dump(man, open(os.path.join(OUT, "inputs-manifest.json"), "w"), ensure_ascii=False, indent=1)
print("done")
