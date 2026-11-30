"""L-088 取数（预注册冻结前运行；只取数、只做行数 / 日期 / 来源一致性核对，不算任何收益）。
用法：python3 -I fetch_inputs.py <输出目录>
输出 <输出目录>/inputs.json.gz（全部原始序列，按来源分键）与 inputs-manifest.json（URL、取数时间、行数、起止、SHA-256）。
公开免费接口，无密钥、不带个人信息，普通浏览器 User-Agent，串行限速。

来源：
- 中证指数官网 index-perf（000300、000922、H00300、H00905、H00852、H00993、H20184、399975、000688、H00986–H00995）
- 国证指数官网 hq.cnindex.com.cn（399606 创业板指全收益「创业板R」、399006 创业板指）
- 东方财富 push2his（399606 不复权，核对用；ETF 前复权日线 512100、510500，L-063 快照里没有的两只）
"""
import json, os, sys, time, gzip, hashlib, datetime as dt, urllib.request

OUT = sys.argv[1]
END = "2026-11-27"
UA = "Mozilla/5.0"
man, data = {}, {}


def now():
    return dt.datetime.now(dt.UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def get(url, headers=None, tries=5, wait=8):
    h = {"User-Agent": UA, **(headers or {})}
    for t in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=h), timeout=60) as r:
                return r.read()
        except Exception as e:  # noqa: BLE001
            print("retry", t, url[:100], e, flush=True)
            time.sleep(wait * (t + 1))
    raise SystemExit("failed " + url)


def keep(key, rows, url, note=""):
    rows = [r for r in rows if r[0] <= END]
    raw = json.dumps(rows, ensure_ascii=False).encode()
    data[key] = rows
    man[key] = {"url": url, "fetched_at": now(), "rows": len(rows), "first": rows[0][0] if rows else None,
                "last": rows[-1][0] if rows else None, "sha256_rows": hashlib.sha256(raw).hexdigest(), "note": note}
    print(key, len(rows), man[key]["first"], man[key]["last"], flush=True)


def csindex(code):
    """4 年一段，起始日都选元旦（非交易日），剔除 tradeDate = 查询起始日的假行（L-056 DATA.md 第三节）；
    段与段重叠 10 天，重叠日收盘必须相同。"""
    rows, urls = {}, []
    for y in range(2004, 2027, 4):
        s, e = f"{y}0101", f"{y + 4}0110"
        url = f"https://www.csindex.com.cn/csindex-home/perf/index-perf?indexCode={code}&startDate={s}&endDate={e}"
        urls.append(url)
        for r in json.loads(get(url)).get("data") or []:
            if r["tradeDate"] == s or not r["close"] or r["close"] <= 0:
                continue
            d = f"{r['tradeDate'][:4]}-{r['tradeDate'][4:6]}-{r['tradeDate'][6:]}"
            if d in rows and abs(rows[d] - r["close"]) > 1e-9:
                raise SystemExit(f"{code} overlap mismatch {d}")
            rows[d] = r["close"]
        time.sleep(1.5)
    return [[d, rows[d]] for d in sorted(rows)], urls[0].replace("startDate=20040101&endDate=20080110", "startDate=<Y>0101&endDate=<Y+4>0110")


def cnindex(code, start):
    url = (f"https://hq.cnindex.com.cn/market/market/getIndexDailyDataWithDataFormat?indexCode={code}"
           f"&startDate={start}&endDate={END}&frequency=day")
    d = json.loads(get(url))["data"]
    items = d["item"]
    ic = items.index("close")
    rows = sorted([[x[0], float(x[ic])] for x in d["data"]])
    return rows, url


def em(secid, fqt):
    url = ("https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=%s&klt=101&fqt=%d&beg=20040101&end=%s"
           "&fields1=f1,f2,f3&fields2=f51,f52,f53&lmt=10000" % (secid, fqt, END.replace("-", "")))
    j = json.loads(get(url, {"Referer": "https://quote.eastmoney.com/"}))
    if j.get("rc") != 0 or str(j["data"]["code"]) != secid.split(".")[1]:
        raise SystemExit("eastmoney bad " + secid)
    return [[x.split(",")[0], float(x.split(",")[1]), float(x.split(",")[2])] for x in j["data"]["klines"]], url


os.makedirs(OUT, exist_ok=True)
for code, note in [
    ("000300", "沪深300 价格指数，择时分子"), ("000922", "中证红利 价格指数，择时分母"),
    ("H00300", "沪深300 全收益，对照 H 与 C2 核心"), ("H00905", "中证500 全收益，探索"), ("H00852", "中证1000 全收益，探索"),
    ("H00993", "中证全指信息技术 全收益，探索"), ("H20184", "中证全指半导体产品与设备 全收益，探索（事后挑出）"),
    ("399975", "中证全指证券公司 价格指数，探索（事后挑出）"), ("000688", "科创50 价格指数，探索（样本短）"),
] + [(f"H009{n}", "中证全指一级行业 全收益，探索 E11「大主线」") for n in range(86, 96)]:
    rows, url = csindex(code)
    keep("csi_" + code, rows, url, note)

rows, url = cnindex("399606", "2010-06-01"); keep("cni_399606", rows, url, "创业板指全收益（创业板R），C1 / C2 进攻资产，主数据")
time.sleep(2)
rows, url = cnindex("399006", "2010-06-01"); keep("cni_399006", rows, url, "创业板指 价格指数，探索（L-004 创业板择时分子）")
time.sleep(2)
rows, url = em("0.399606", 0); keep("em_399606", [[r[0], r[2]] for r in rows], url, "东财创业板R 收盘，核对用")
time.sleep(2)
for code in ("512100", "510500"):
    rows, url = em(("1." if code.startswith("5") else "0.") + code, 1)
    keep("em_etf_" + code, rows, url, "ETF 东财前复权日线 [日期, 开盘, 收盘]，ETF 描述性对照")
    time.sleep(2)

blob = gzip.compress(json.dumps(data, ensure_ascii=False, sort_keys=True).encode(), mtime=0)
open(os.path.join(OUT, "inputs.json.gz"), "wb").write(blob)
man["_file"] = {"inputs.json.gz_sha256": hashlib.sha256(blob).hexdigest(), "end": END}
json.dump(man, open(os.path.join(OUT, "inputs-manifest.json"), "w"), ensure_ascii=False, indent=1)
print("done")
