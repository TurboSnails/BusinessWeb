"""L-145 取数（预注册冻结前运行；只取数、只计数，不算任何候选或对照收益）。

用法（仓库根目录）：python3 -I docs/research/shibor-rotation-cn-2026-12-14/fetch_inputs.py <输出目录> [原始响应缓存目录]
输出 <输出目录>/inputs.json.gz（全部原始序列，按来源分键）与 inputs-manifest.json（URL、取数时间、行数、起止、SHA-256）。

来源（公开免费接口，无密钥；请求头只有通用 User-Agent / Referer，不带任何个人信息；串行限速）：
- 东方财富数据中心利率表 RPT_IMP_INTRESTRATEN：Shibor 3M（INDICATOR_ID 203），与 L-093 / L-137 / L-139 同一来源
- 中证指数官网 index-perf 日收盘：H00922 中证红利全收益、H20269 红利低波全收益、H00300 沪深 300 全收益、
  H00918 沪深 300 成长全收益、H00905 中证 500 全收益
- 国证指数官网 hq.cnindex.com.cn：399606 创业板指全收益（创业板R）
"""
import datetime as dt
import gzip
import hashlib
import json
import os
import sys
import time
import urllib.parse
import urllib.request

OUT = sys.argv[1]
CACHE = sys.argv[2] if len(sys.argv) > 2 else None
END = "2026-12-11"  # 取数日 2026-12-14（周一）之前最后一个交易日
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


def shibor_3m():
    base = "https://datacenter-web.eastmoney.com/api/data/v1/get?"
    rows, urls, page = {}, [], 1
    while True:
        qs = urllib.parse.urlencode({
            "reportName": "RPT_IMP_INTRESTRATEN", "columns": "REPORT_DATE,REPORT_PERIOD,IR_RATE,INDICATOR_ID",
            "filter": '(MARKET_CODE="001")(CURRENCY_CODE="CNY")(INDICATOR_ID="203")(REPORT_DATE<=\'%s\')' % END,
            "pageNumber": str(page), "pageSize": "500", "sortColumns": "REPORT_DATE", "sortTypes": "-1",
            "source": "WEB", "client": "WEB"})
        url = base + qs
        urls.append(url)
        j = json.loads(get(url, {"Referer": "https://data.eastmoney.com/"}))
        res = j.get("result") or {}
        for r in res.get("data") or []:
            d = str(r["REPORT_DATE"])[:10]
            if r.get("IR_RATE") is None:
                continue
            v = float(r["IR_RATE"])
            if d in rows and abs(rows[d] - v) > 1e-9:
                raise SystemExit("shibor duplicate mismatch " + d)
            rows[d] = v
        pages = res.get("pages") or 1
        if page >= pages:
            break
        page += 1
        time.sleep(1.5)
    return [[d, rows[d]] for d in sorted(rows)], urls[0].replace("pageNumber=1", "pageNumber={1..%d}" % page)


def csi_daily(code):
    """中证官网日线，按约 4 年分段；起始日选周末（接口在 tradeDate = startDate 处多一行假行，按此剔除）。"""
    starts = ["20041128", "20081228", "20121230", "20161225", "20201227", "20241229"]
    ends = ["20090105", "20130105", "20170105", "20210105", "20250105", END.replace("-", "")]
    rows, urls = {}, []
    for s, e in zip(starts, ends):
        url = "https://www.csindex.com.cn/csindex-home/perf/index-perf?indexCode=%s&startDate=%s&endDate=%s" % (code, s, e)
        urls.append(url)
        cached = CACHE and os.path.exists(os.path.join(CACHE, hashlib.sha256(url.encode()).hexdigest()[:24]))
        j = json.loads(get(url))
        for r in j.get("data") or []:
            d = r["tradeDate"]
            if d == s or r.get("close") in (None, 0):
                continue
            iso = "%s-%s-%s" % (d[:4], d[4:6], d[6:])
            if iso in rows and abs(rows[iso] - float(r["close"])) > 1e-9:
                raise SystemExit("CSI overlap mismatch %s %s" % (code, iso))
            rows[iso] = float(r["close"])
        if not cached:
            time.sleep(8)
    return [[d, rows[d]] for d in sorted(rows) if d <= END], " | ".join(urls)


def cnindex(code, start):
    url = ("https://hq.cnindex.com.cn/market/market/getIndexDailyDataWithDataFormat?indexCode=%s"
           "&startDate=%s&endDate=%s&frequency=day" % (code, start, END))
    d = json.loads(get(url))["data"]
    ic = d["item"].index("close")
    return sorted([[x[0], float(x[ic])] for x in d["data"]]), url


os.makedirs(OUT, exist_ok=True)
rows, url = shibor_3m()
keep("shibor_3m", rows, url, "Shibor 3M 日度（%），信号")
for code, note in [
    ("H00922", "中证红利全收益，C1 红利腿"),
    ("H20269", "中证红利低波动全收益，C2 红利腿"),
    ("H00300", "沪深 300 全收益，主对照 H"),
    ("H00918", "沪深 300 成长全收益，探索（2007 起的长窗口成长腿）"),
    ("H00905", "中证 500 全收益，探索（2008 危机回放时成长腿代理）"),
]:
    rows, url = csi_daily(code)
    keep("csi_" + code, rows, url, note)
rows, url = cnindex("399606", "2010-06-01")
keep("cni_399606", rows, url, "创业板指全收益（创业板R），C1 / C2 成长腿")

blob = gzip.compress(json.dumps(data, ensure_ascii=False, sort_keys=True).encode(), mtime=0)
open(os.path.join(OUT, "inputs.json.gz"), "wb").write(blob)
man["_file"] = {"inputs.json.gz_sha256": hashlib.sha256(blob).hexdigest(), "end": END}
json.dump(man, open(os.path.join(OUT, "inputs-manifest.json"), "w"), ensure_ascii=False, indent=1)
print("done")
