"""L-100 取数（预注册冻结前运行；只取数、只做单序列数据质量核对，不算任何候选与对照的相对收益）。
用法：python3 -I fetch_inputs.py <输出目录>
输出 <输出目录>/inputs.json.gz（全部原始序列，按来源分键）与 inputs-manifest.json（URL、取数时间、行数、起止、SHA-256）。
公开接口，无密钥、不带个人信息，串行限速。只用公开指数 / ETF，不读 factorlab 锁箱、不用个股数据。"""
import json, os, sys, time, gzip, hashlib, datetime as dt, urllib.request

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


def em_kline(secid, klt=101, fqt=0):
    url = ("https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=%s&klt=%d&fqt=%d&beg=19000101&end=20500101"
           "&fields1=f1,f2,f3&fields2=f51,f53" % (secid, klt, fqt))
    k = json.loads(get(url, {"Referer": "https://quote.eastmoney.com/"}))["data"]["klines"]
    return [[x.split(",")[0], float(x.split(",")[1])] for x in k], url


def csindex(code):
    url = "https://www.csindex.com.cn/csindex-home/perf/index-perf?indexCode=%s&startDate=20000101&endDate=20261130" % code
    d = json.loads(get(url, {"Accept": "application/json"}))["data"]
    rows = [[x["tradeDate"][:4] + "-" + x["tradeDate"][4:6] + "-" + x["tradeDate"][6:], float(x["close"])] for x in d]
    return [r for r in rows if r[0] != "2000-01-01"], url  # 接口第一行是 2000-01-01 占位


def fred(sid):
    url = "https://fred.stlouisfed.org/graph/fredgraph.csv?id=" + sid
    lines = get(url).decode().strip().splitlines()[1:]
    return [[l.split(",")[0], float(l.split(",")[1])] for l in lines if l.split(",")[1] not in (".", "")], url


# 1) 恒生 AH 系列（东财）：A 股篮子（人民币）、H 股篮子（港元）、A+H、精明指数（美元）、AH 溢价指数
for sec, note in [("124.AHXA", "恒生AH股A指数（价格，人民币；冻结前用 FX 与 HSAHP 核对确认币种）——C1 A 股篮子"),
                  ("124.AHXH", "恒生AH股H指数（价格，港元）——C1 H 股篮子"),
                  ("124.AHXAH", "恒生AH股A+H指数（价格）——报告项"),
                  ("124.HSCAHSI", "恒生沪深港通AH股精明指数（价格，美元，发布 2013-07-22，回溯到 2006-01-03）——C2"),
                  ("124.HSSHHKAH", "中证恒生沪港通AH股精明指数（东财 2019-08 起）——探索"),
                  ("100.HSAHP", "恒生沪深港通AH股溢价指数 HSAHP（A 相对 H 的价格比 × 100，同币种）——C1 信号"),
                  ("124.HSCEIGTRI", "恒生中国企业指数总收益 GTR（2019-08 起）——核对 2828 股息近似")]:
    rows, url = em_kline(sec); keep("em_" + sec.split(".")[1].lower(), rows, url, note); time.sleep(2)

# 2) 恒生国企指数价格（东财）与 2828 恒生中国企业 ETF 不复权 / 后复权（推出分红）——探索的 H 股代理
rows, url = em_kline("100.HSCEI"); keep("em_hscei", rows, url, "恒生中国企业指数价格（探索代理）"); time.sleep(2)
for fq in (0, 2):
    rows, url = em_kline("116.02828", 101, fq)
    keep("em_2828_fqt%d" % fq, rows, url, "fqt0 不复权；fqt2 后复权（加法），只用于推出分红"); time.sleep(3)

# 3) 中证官网：上证 50 全收益 / 价格（A 股篮子股息代理）、沪深 300 全收益 / 价格、上证 50AH 优选、沪港 AH 溢价、沪港精明
for code, note in [("H00016", "上证50全收益——A 股篮子股息率代理（与价格指数之比）"),
                   ("000016", "上证50价格"),
                   ("H00300", "沪深300全收益——探索代理 / 股息代理敏感性"),
                   ("000300", "沪深300价格"),
                   ("950090", "上证50AH优选指数（人民币，发布 2015-12-10，回溯到 2004-12-31）——探索"),
                   ("H50066", "上证沪港通AH溢价指数（2005 起）——探索信号"),
                   ("SHHKSI", "沪港精明指数（2014-11-17 起）——探索")]:
    rows, url = csindex(code); keep("csi_" + code.lower(), rows, url, note); time.sleep(2)

# 4) FRED 汇率：人民币 / 美元、港元 / 美元（H.10 纽约中午买入价）
for sid in ("DEXCHUS", "DEXHKUS"):
    rows, url = fred(sid); keep("fred_" + sid.lower(), rows, url, "日度，月末取当月最后一个有值日"); time.sleep(2)
# 5) FRED / OECD 中国 3 个月银行间利率（月度，年化 %）——人民币现金，只用于夏普
rows, url = fred("IR3TIB01CNM156N"); keep("fred_ir3tib01cnm156n", rows, url, "月度（月初日期标记当月），年化 %；缺月沿用上月")

os.makedirs(OUT, exist_ok=True)
blob = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode()
with gzip.GzipFile(os.path.join(OUT, "inputs.json.gz"), "wb", mtime=0) as f:
    f.write(blob)
man["_file"] = {"inputs.json.gz_sha256_uncompressed": hashlib.sha256(blob).hexdigest(), "written_at": now()}
man["_factsheet"] = {
    "source": "https://www.hsi.com.hk/static/uploads/contents/en/dl_centre/factsheets/hscahsie.pdf（重定向到 hscahsi.pdf，2026-10 版，2026-11-30 下载）",
    "index": "HSCAHSI", "launch_date": "2013-07-22", "base_date": "2006-01-03", "base": 1000, "currency": "USD",
    "as_of": "2026-10-30", "HSCAHSI": 6153.34, "HSCAHSI_TRI": 13360.74, "dividend_yield_pct": 3.87,
    "pct_change_5y": {"price": 14.04, "tri": 46.83}, "pct_change_3y": {"price": 50.19, "tri": 73.73},
    "share_type_weights": {"A": 16.24, "H": 83.76}, "constituents": 163,
    "note": "总收益指数只有月报水平，无免费历史序列；只作 C2 股息代理的全期 / 近 5 年锚点（报告项）"}
man["_methodology"] = {
    "source": "Hang Seng Indexes, Index Methodology General Guide v1.8 (Dec 2022) §6.5 Smart Selection and Share Class Switch",
    "rule": "每家 AH 公司选价格较低的股份类别；AHPR（A 价 / 外汇调整后 H 价）> 1.03 由 A 换 H、< 0.97 由 H 换 A，区间内不变；每月第一个周五换，用前两日收盘"}
json.dump(man, open(os.path.join(OUT, "inputs-manifest.json"), "w"), ensure_ascii=False, indent=1)
print("done")
