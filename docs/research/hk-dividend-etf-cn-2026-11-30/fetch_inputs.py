"""L-111 取数：境内港股通高股息 / 港股红利类 ETF 实盘复核的输入快照。
只读公开免费接口；请求头只带通用浏览器 User-Agent 与站内 Referer，不带任何个人信息；串行、限速。

用法（研究目录内）：python3 -I fetch_inputs.py universe   → universe.json（候选池与筛选，不含任何价格 / 净值）
                     python3 -I fetch_inputs.py series     → inputs.json.gz + inputs-manifest.json（入选 ETF 与对照的全部序列）

数据来源：
  1. 天天基金全部基金代码表 fund.eastmoney.com/js/fundcode_search.js（名称预筛）
  2. 天天基金 F10 基本概况 fundf10.eastmoney.com/jbgk_<code>.html（全称、类型、成立日、净资产规模、费率、跟踪标的）
  3. 天天基金 F10 分红送配 fundf10.eastmoney.com/fhsp_<code>.html（除息日、每 10 份派现、拆分折算）——比例复权的事件表
  4. 天天基金 pingzhongdata fund.eastmoney.com/pingzhongdata/<code>.js 的 Data_netWorthTrend（单位净值、当日分红 unitMoney）
  5. 场内日线不复权：东财 push2his（fqt=0）；本机网络对 push2his 返回空响应（见 SPEC 第 2 节），
     退回腾讯 web.ifzq.gtimg.cn newfqkline（复权参数留空 = 不复权；含成交额），另取新浪 K 线（不复权）逐日核对
  6. 中证官网 index-perf：H20914 / H20915（港股通高股息全收益 港元 / 人民币）、930914 / 930915（价格）及各入选 ETF 跟踪指数的中证全收益版
恒指价格与盈富 2800 分红复用 L-083 快照 docs/research/hk-timing-2026-11-30/inputs.json.gz（run.py 校验 SHA-256），这里不重复取。
"""
import datetime as dt
import gzip
import hashlib
import json
import os
import re
import sys
import time
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36"
END = "2026-11-27"          # 与 L-083 快照（恒指、盈富）最后一天对齐
LISTED_BY = "2024-11-29"    # 上市满 2 年：首个交易日不晚于此日
TOP_N = 6                   # 按净资产规模取前 6 只
L098_INDEX = "中证港股通高股息投资"  # 另加：跟踪 L-098 指数（H20914 / H20915 同一指数）且满 2 年的全部 ETF，不论规模
CONTROL = ["159920"]        # 恒生 ETF 对照（华夏恒生 ETF，QDII）


def now():
    return dt.datetime.now(dt.UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def get(url, referer=None, tries=5, timeout=30):
    last = None
    for t in range(tries):
        try:
            h = {"User-Agent": UA}
            if referer:
                h["Referer"] = referer
            with urllib.request.urlopen(urllib.request.Request(url, headers=h), timeout=timeout) as r:
                b = r.read()
            if not b:
                raise RuntimeError("empty")
            return b
        except Exception as e:  # noqa: BLE001
            last = e
            time.sleep(2 * (t + 1))
    raise RuntimeError(f"failed {url}: {last}")


def text_of(html):
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", html))


# ------------------------------------------------------------------ 候选池
NAME_PRE = (re.compile(r"港|恒生|恒指|H股|香港"), re.compile(r"红利|股息|高息"))
INDEX_RULE = (re.compile(r"港股通|恒生|香港|港股"), re.compile(r"高股息|红利|股息"))


def jbgk(code):
    url = f"https://fundf10.eastmoney.com/jbgk_{code}.html"
    t = text_of(get(url, "https://fundf10.eastmoney.com/").decode("utf-8", "ignore"))
    i = t.find("基金全称")
    seg = t[i:i + 1200]

    def f(pat):
        m = re.search(pat, seg)
        return m.group(1).strip() if m else None
    return url, {
        "fullName": f(r"基金全称 (.+?) 基金简称"), "shortName": f(r"基金简称 (.+?) 基金代码"),
        "type": f(r"基金类型 (.+?) 发行日期"), "inception": f(r"成立日期/规模 (\d{4}年\d{2}月\d{2}日)"),
        "netAssets": f(r"净资产规模 ([\d.,]+亿元)"), "netAssetsAsOf": f(r"净资产规模 [\d.,]+亿元（截止至：(\d{4}年\d{2}月\d{2}日)）"),
        "mgmtFee": f(r"管理费率 ([\d.]+%)"), "custodyFee": f(r"托管费率 ([\d.]+%)"),
        "benchmark": f(r"业绩比较基准 (.+?) 跟踪标的"), "trackIndex": f(r"跟踪标的 (.+?) ◆"),
        "divSinceInception": f(r"成立来分红 (.+?) 管理费率"),
        "qdii": "QDII" in (f(r"基金全称 (.+?) 基金简称") or ""),
        "investChannel": ("QDII" if re.search(r"合格境内机构投资者\(QDII\)境外投资额度", t) else "") +
                         ("+港股通" if re.search(r"互联互通机制", t) else ""),
    }


def tencent_symbol(code):
    return ("sh" if code[0] in "56" else "sz") + code


def tencent_daily(code, start_year=2010):
    """不复权日线（复权参数留空），逐年取：[date, open, close, high, low, volume(手), amount(万元)]"""
    sym, rows, urls = tencent_symbol(code), {}, []
    for y in range(start_year, int(END[:4]) + 1):
        url = f"https://web.ifzq.gtimg.cn/appstock/app/newfqkline/get?param={sym},day,{y}-01-01,{y}-12-31,640,"
        d = json.loads(get(url, "https://gu.qq.com/"))["data"][sym]
        day = d.get("day") or []
        for x in day:
            if x[0] <= END:
                rows[x[0]] = [x[0], float(x[1]), float(x[2]), float(x[3]), float(x[4]), float(x[5]), float(x[8])]
        urls.append(url)
        time.sleep(0.4)
    return [rows[k] for k in sorted(rows)], urls


def universe():
    url = "https://fund.eastmoney.com/js/fundcode_search.js"
    raw = get(url, "https://fund.eastmoney.com/")
    s = raw.decode("utf-8-sig")
    arr = json.loads(s[s.index("["):s.rindex("]") + 1])
    pre = [a for a in arr if "ETF" in a[2] and "联接" not in a[2] and NAME_PRE[0].search(a[2]) and NAME_PRE[1].search(a[2])]
    out = {"_source": {"url": url, "fetched_at": now(), "sha256": hashlib.sha256(raw).hexdigest(), "allFunds": len(arr),
                       "namePrefilter": "名称含 ETF、不含 联接，且含（港|恒生|恒指|H股|香港）与（红利|股息|高息）"},
           "candidates": []}
    for a in pre + [x for x in arr if x[0] in CONTROL]:
        code = a[0]
        u, m = jbgk(code)
        time.sleep(0.6)
        bars, _ = tencent_daily(code, 2012)
        m.update({"code": code, "listName": a[2], "listType": a[3], "jbgkUrl": u,
                  "firstTrade": bars[0][0] if bars else None, "barsToEnd": len(bars)})
        idx = m.get("trackIndex") or ""
        m["indexRule"] = bool(INDEX_RULE[0].search(idx) and INDEX_RULE[1].search(idx))
        m["listed2y"] = bool(m["firstTrade"] and m["firstTrade"] <= LISTED_BY)
        m["netAssetsYi"] = float(m["netAssets"].replace("亿元", "").replace(",", "")) if m.get("netAssets") else None
        out["candidates"].append(m)
        print(code, a[2], idx, m["firstTrade"], m["netAssets"], m["investChannel"], flush=True)
    select(out)
    json.dump(out, open(os.path.join(HERE, "universe.json"), "w"), ensure_ascii=False, indent=1)
    print("eligible", out["eligible"], "selected", out["selected"])


def select(out):
    """筛选只看跟踪指数、上市日、规模，不看任何收益。"""
    for m in out["candidates"]:
        m["qdiiStructure"] = "QDII" in (m.get("fullName") or "")
    elig = [c for c in out["candidates"] if c["code"] not in CONTROL and c["indexRule"] and c["listed2y"]]
    elig.sort(key=lambda c: (-(c["netAssetsYi"] or 0), c["code"]))
    out["eligible"] = [c["code"] for c in elig]
    top = [c["code"] for c in elig[:TOP_N]]
    l098 = [c["code"] for c in elig if (c.get("trackIndex") or "").startswith(L098_INDEX) and c["code"] not in top]
    out["selected"] = top + l098
    out["rule"] = {"indexRule": "跟踪标的名称含（港股通|恒生|香港|港股）且含（高股息|红利|股息）", "listedBy": LISTED_BY,
                   "rank": "净资产规模（jbgk 页，2026-09-30 季报）从大到小，取前 %d 只" % TOP_N,
                   "plus": "另加跟踪「%s」指数（L-098 的 H20914/H20915 所属指数）且满 2 年的全部 ETF" % L098_INDEX,
                   "topN": TOP_N, "control": CONTROL}
    print("eligible", out["eligible"], "selected", out["selected"])


def reselect():
    p = os.path.join(HERE, "universe.json")
    out = json.load(open(p))
    select(out)
    json.dump(out, open(p, "w"), ensure_ascii=False, indent=1)


# ------------------------------------------------------------------ 序列
def fhsp(code):
    url = f"https://fundf10.eastmoney.com/fhsp_{code}.html"
    s = get(url, "https://fundf10.eastmoney.com/").decode("utf-8", "ignore")
    t = text_of(s)
    i, k = t.find("分红送配详情"), t.find("拆分详情")
    j = t.find("分红送配公告", k)
    div_txt, spl_txt = t[i:k], t[k:j if j > 0 else k + 3000]
    divs = [{"record": a, "ex": b, "per10": float(c), "pay": d}
            for a, b, c, d in re.findall(r"(\d{4}-\d{2}-\d{2}) (\d{4}-\d{2}-\d{2}) 每10份派现金([\d.]+)元 (\d{4}-\d{2}-\d{2})", div_txt)]
    splits = [{"date": a, "type": b, "ratio": c}
              for a, b, c in re.findall(r"(\d{4}-\d{2}-\d{2}) (\S+) (1:[\d.]+|[\d.]+:[\d.]+)", spl_txt)]
    return url, {"dividends": divs, "splits": splits, "divText": div_txt, "splitText": spl_txt}


def pingzhong(code):
    url = f"https://fund.eastmoney.com/pingzhongdata/{code}.js"
    s = get(url, "https://fund.eastmoney.com/").decode("utf-8", "ignore")
    a = json.loads(re.search(r"Data_netWorthTrend = (\[.*?\]);", s).group(1))
    tz = dt.timezone(dt.timedelta(hours=8))
    rows = [[dt.datetime.fromtimestamp(x["x"] / 1000, tz).strftime("%Y-%m-%d"), x["y"], x.get("unitMoney") or ""]
            for x in a]
    m = re.search(r"Data_fluctuationScale = (\{.*?\});", s)
    scale = json.loads(m.group(1)) if m else None
    return url, [r for r in rows if r[0] <= END], scale


def sina_daily(code):
    sym = tencent_symbol(code)
    url = ("https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?"
           f"symbol={sym}&scale=240&ma=no&datalen=3000")
    a = json.loads(get(url, "https://finance.sina.com.cn/"))
    return url, [[x["day"], float(x["close"])] for x in a if x["day"] <= END]


def eastmoney_daily(code):
    secid = ("1." if code[0] in "56" else "0.") + code
    url = (f"https://push2his.eastmoney.com/api/qt/stock/kline/get?secid={secid}&klt=101&fqt=0&beg=20100101&end=20261127"
           "&fields1=f1,f2,f3&fields2=f51,f53,f57&lmt=10000")
    j = json.loads(get(url, "https://quote.eastmoney.com/", tries=2, timeout=15))
    return url, [[x.split(",")[0], float(x.split(",")[1]), float(x.split(",")[2])] for x in j["data"]["klines"]]


def csindex(code):
    url = f"https://www.csindex.com.cn/csindex-home/perf/index-perf?indexCode={code}&startDate=20000101&endDate={END.replace('-', '')}"
    d = json.loads(get(url, "https://www.csindex.com.cn/"))["data"]
    rows = [[x["tradeDate"][:4] + "-" + x["tradeDate"][4:6] + "-" + x["tradeDate"][6:], float(x["close"])] for x in d]
    return url, [r for r in rows if r[0] != "2000-01-01"], (d[0].get("indexNameCnAll") if d else None)


def series():
    U = json.load(open(os.path.join(HERE, "universe.json")))
    codes = U["selected"] + CONTROL
    extra_idx = sorted(set(sys.argv[2:]))  # 跟踪指数的中证全收益代码（命令行给出，见 SPEC）
    data, man = {}, {}
    em_fail = 0

    def keep(key, rows, url, note=""):
        data[key] = rows
        b = json.dumps(rows, ensure_ascii=False).encode()
        man[key] = {"url": url if isinstance(url, str) else url[0], "fetched_at": now(),
                    "rows": len(rows), "first": rows[0][0] if rows and isinstance(rows[0], list) else None,
                    "last": rows[-1][0] if rows and isinstance(rows[-1], list) else None,
                    "sha256_rows": hashlib.sha256(b).hexdigest(), "note": note}
        print(key, man[key]["rows"], man[key]["first"], man[key]["last"], flush=True)

    for c in codes:
        rows, urls = tencent_daily(c, 2012 if c in CONTROL else 2021)
        keep(f"tx_{c}_daily", rows, urls[0], "腾讯 newfqkline 不复权日线：date, open, close, high, low, 成交量(手), 成交额(万元)")
        u, rows = sina_daily(c); keep(f"sina_{c}_daily", rows, u, "新浪 K 线不复权收盘，核对腾讯"); time.sleep(0.6)
        if em_fail < 2:  # 东财连续两只失败后不再尝试（本机网络 push2his 返回空响应）
            try:
                u, rows = eastmoney_daily(c); keep(f"em_{c}_fqt0", rows, u, "东财不复权（若可取）")
            except Exception as e:  # noqa: BLE001
                em_fail += 1
                man[f"em_{c}_fqt0"] = {"error": str(e)[:200], "fetched_at": now()}
                print("em fail", c, str(e)[:80])
        else:
            man[f"em_{c}_fqt0"] = {"error": "skipped after 2 consecutive failures", "fetched_at": now()}
        u = f"https://fundf10.eastmoney.com/jbgk_{c}.html"
        t = text_of(get(u, "https://fundf10.eastmoney.com/").decode("utf-8", "ignore"))
        i = t.find("基金全称")
        data[f"jbgk_{c}"] = t[i:i + 4000]  # 基本概况原文（全称、费率、跟踪标的、投资范围中的 QDII / 港股通通道说明）
        man[f"jbgk_{c}"] = {"url": u, "fetched_at": now(), "sha256_text": hashlib.sha256(t.encode()).hexdigest()}
        time.sleep(0.6)
        u, f = fhsp(c); data[f"fhsp_{c}"] = f
        man[f"fhsp_{c}"] = {"url": u, "fetched_at": now(), "dividends": len(f["dividends"]), "splits": len(f["splits"])}
        print("fhsp", c, len(f["dividends"]), len(f["splits"])); time.sleep(0.6)
        u, rows, scale = pingzhong(c)
        keep(f"nav_{c}", rows, u, "天天基金单位净值：date, 单位净值, 当日分红说明 unitMoney"); data[f"scale_{c}"] = scale
        time.sleep(0.6)
    for code in ["H20914", "H20915", "930914", "930915"] + extra_idx:
        u, rows, name = csindex(code)
        keep("csi_" + code.lower(), rows, u, name or ""); time.sleep(1.5)
    data["universe"] = U
    blob = json.dumps(data, ensure_ascii=False, separators=(",", ":"), sort_keys=True).encode()
    with gzip.GzipFile(os.path.join(HERE, "inputs.json.gz"), "wb", mtime=0) as fh:
        fh.write(blob)
    man["_file"] = {"inputs.json.gz_sha256_uncompressed": hashlib.sha256(blob).hexdigest(), "written_at": now(), "end": END}
    man["_reused"] = {"path": "docs/research/hk-timing-2026-11-30/inputs.json.gz",
                      "keys": ["yahoo_hsi_daily", "em_2800_fqt0", "em_2800_fqt2", "em_hsigtri_daily"],
                      "note": "L-083 快照：恒指价格 + 盈富分红 = 恒指含息近似（L-098 口径）；HSIGTRI 2019-08 起"}
    json.dump(man, open(os.path.join(HERE, "inputs-manifest.json"), "w"), ensure_ascii=False, indent=1)
    print("done", man["_file"])


if __name__ == "__main__":
    {"universe": universe, "select": reselect, "series": series}[sys.argv[1]]()
