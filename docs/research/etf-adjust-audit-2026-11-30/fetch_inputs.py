"""L-095 取数：ETF 复权口径审计的输入快照（只读公开免费接口，请求只带普通浏览器 User-Agent 与站内 Referer）。

名单 = L-063 快照 84 只 ∪ Train 长历史回测 92 只（含三只择时基准 510300 / 510880 / 159915），共 92 只。
每只取：
  1. 东财日 K（push2his kline）fqt=0 不复权、fqt=1 前复权、fqt=2 后复权，字段 日期/开/收/高/低，2000-01-01 至 2026-11-27；
  2. 天天基金 F10「分红送配」页（fundf10.eastmoney.com/fhsp_<code>.html）：逐次除息日与每 10 份派现金、拆分折算日与比例；
另取 Yahoo Finance chart 接口 4 只（510300.SS、510880.SS、159915.SZ、512890.SS）的 adjclose 与分红事件，只作抽检。
输出（同目录）：inputs-raw.json.gz、inputs-manifest.json（含 sha256）。
用法：python3 -I fetch_inputs.py [缓存目录]   （给缓存目录时每只 ETF 取完即存，中断后重跑只补缺的）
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
ROOT = os.path.abspath(os.path.join(HERE, "../../.."))
END = "20261127"
UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36"
EM_HOSTS = ["https://push2his.eastmoney.com", "https://33.push2his.eastmoney.com", "https://91.push2his.eastmoney.com"]


def get(url, referer, tries=5):
    last = None
    for t in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA, "Referer": referer})
            with urllib.request.urlopen(req, timeout=12) as r:
                return r.read()
        except Exception as e:  # noqa: BLE001
            last = e
            time.sleep(2 * (t + 1))
    raise RuntimeError(f"failed {url}: {last}")


def codes():
    s = set(json.load(gzip.open(os.path.join(ROOT, "docs/research/etf-timing-periods-2026-11-29/inputs-bars.json.gz"))))
    tl = json.load(gzip.open(os.path.join(ROOT, "docs/research/train-long-backtests/inputs.json.gz")))
    s |= {e["code"] for e in tl["entries"] if e["kind"] != "index"}
    s |= {"510300", "510880", "159915"}
    return sorted(s)


def kline(code, fqt):
    secid = ("1." if code[0] in "56" else "0.") + code
    err = None
    for h in EM_HOSTS:
        url = (f"{h}/api/qt/stock/kline/get?secid={secid}&klt=101&fqt={fqt}&beg=20000101&end={END}"
               "&fields1=f1,f2,f3&fields2=f51,f52,f53,f54,f55&lmt=10000")
        try:
            j = json.loads(get(url, "https://quote.eastmoney.com/", tries=3))
            d = j.get("data") or {}
            if j.get("rc") != 0 or str(d.get("code")) != code:
                raise RuntimeError("bad payload")
            rows = []
            for x in d["klines"]:
                f = x.split(",")
                rows.append([f[0], float(f[1]), float(f[2]), float(f[3]), float(f[4])])
            return url, rows
        except Exception as e:  # noqa: BLE001
            err = e
    raise RuntimeError(f"{code} fqt={fqt}: {err}")


def fhsp(code):
    url = f"https://fundf10.eastmoney.com/fhsp_{code}.html"
    s = get(url, "https://fundf10.eastmoney.com/").decode("utf-8", "ignore")
    i, k = s.find("分红送配详情"), s.find("拆分详情")
    j = s.find("分红送配公告", k)
    if i < 0 or k < 0:
        raise RuntimeError(f"{code} fhsp page layout")
    div_txt = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", s[i:k]))
    spl_txt = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", s[k:j if j > 0 else k + 6000]))
    divs = [{"record": a, "ex": b, "per10": float(c), "pay": d}
            for a, b, c, d in re.findall(r"(\d{4}-\d{2}-\d{2}) (\d{4}-\d{2}-\d{2}) 每10份派现金([\d.]+)元 (\d{4}-\d{2}-\d{2})", div_txt)]
    splits = [{"date": a, "type": b, "ratio": c}
              for a, b, c in re.findall(r"(\d{4}-\d{2}-\d{2}) (\S+) (1:[\d.]+|[\d.]+:[\d.]+)", spl_txt)]
    return url, {"dividends": divs, "splits": splits, "divText": div_txt[:4000], "splitText": spl_txt[:1500]}


def yahoo(sym):
    url = f"https://query1.finance.yahoo.com/v8/finance/chart/{sym}?period1=1262304000&period2=1796083200&interval=1d&events=div%2Csplit"
    j = json.loads(get(url, "https://finance.yahoo.com/"))
    r = j["chart"]["result"][0]
    ts = r["timestamp"]
    q = r["indicators"]["quote"][0]
    adj = r["indicators"]["adjclose"][0]["adjclose"]
    tz = dt.timezone(dt.timedelta(hours=8))
    rows = [[dt.datetime.fromtimestamp(t, tz).strftime("%Y-%m-%d"), c, a] for t, c, a in zip(ts, q["close"], adj) if c is not None and a is not None]
    divs = sorted([[dt.datetime.fromtimestamp(int(v["date"]), tz).strftime("%Y-%m-%d"), v["amount"]] for v in r.get("events", {}).get("dividends", {}).values()])
    return url, {"rows": rows, "dividends": divs}


def main():
    data, man = {"kline": {}, "fhsp": {}, "yahoo": {}}, {}
    cs = codes()
    cache = sys.argv[1] if len(sys.argv) > 1 else None
    if cache:
        os.makedirs(cache, exist_ok=True)
    print(len(cs), "codes", flush=True)
    shard = os.environ.get("SHARD")  # 形如 "1/3"：并行分片取数（只写缓存），不给时按顺序取全部
    todo = [c for i, c in enumerate(cs) if not shard or i % int(shard.split("/")[1]) == int(shard.split("/")[0])]
    for c in todo:
        cf = os.path.join(cache, c + ".json") if cache else None
        if cf and os.path.exists(cf):
            got = json.load(open(cf))
            data["kline"].update(got["kline"]); data["fhsp"][c] = got["fhsp"]; man.update(got["man"])
            continue
        for fqt in (0, 1, 2):
            url, rows = kline(c, fqt)
            data["kline"][f"{c}_fqt{fqt}"] = rows
            man[f"kline_{c}_fqt{fqt}"] = {"url": url, "rows": len(rows), "first": rows[0][0], "last": rows[-1][0],
                                          "fetched_at": dt.datetime.now(dt.UTC).strftime("%Y-%m-%dT%H:%M:%SZ")}
            time.sleep(0.6)
        url, f = fhsp(c)
        data["fhsp"][c] = f
        man[f"fhsp_{c}"] = {"url": url, "dividends": len(f["dividends"]), "splits": len(f["splits"]),
                            "fetched_at": dt.datetime.now(dt.UTC).strftime("%Y-%m-%dT%H:%M:%SZ")}
        print(c, len(data["kline"][f"{c}_fqt0"]), "divs", len(f["dividends"]), "splits", len(f["splits"]), flush=True)
        if cf:
            json.dump({"kline": {k: v for k, v in data["kline"].items() if k.startswith(c + "_")}, "fhsp": f,
                       "man": {k: v for k, v in man.items() if c in k}}, open(cf, "w"))
        time.sleep(0.6)
    if shard:
        return 0
    for s in ["510300.SS", "510880.SS", "159915.SZ", "512890.SS"]:
        try:
            url, y = yahoo(s)
            data["yahoo"][s] = y
            man[f"yahoo_{s}"] = {"url": url, "rows": len(y["rows"]), "dividends": len(y["dividends"]),
                                 "fetched_at": dt.datetime.now(dt.UTC).strftime("%Y-%m-%dT%H:%M:%SZ")}
        except Exception as e:  # noqa: BLE001
            man[f"yahoo_{s}"] = {"error": str(e)[:200]}
        time.sleep(1.5)
    blob = gzip.compress(json.dumps(data, sort_keys=True, ensure_ascii=False).encode(), mtime=0)
    open(os.path.join(HERE, "inputs-raw.json.gz"), "wb").write(blob)
    man["_file"] = {"inputs-raw.json.gz_sha256": hashlib.sha256(blob).hexdigest(), "end": END, "codes": cs}
    json.dump(man, open(os.path.join(HERE, "inputs-manifest.json"), "w"), ensure_ascii=False, indent=1)
    print("done", hashlib.sha256(blob).hexdigest())


if __name__ == "__main__":
    sys.exit(main())
