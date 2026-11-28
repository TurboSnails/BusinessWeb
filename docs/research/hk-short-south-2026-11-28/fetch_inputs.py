"""L-058 冻结后取数（盈富 2800.HK、港元 1 个月 HIBOR、恒指总收益 factsheet）。冻结提交 f5683d76 之后运行。
用法：python3 -I fetch_inputs.py <data-raw/hk-short-south/raw 目录> [--only yahoo|em|hibor]
原始响应存到 <raw>/prices/，并把 URL、取数时间、行数、起止、SHA-256 写入 <raw>/../inputs-manifest.json。
公开接口、无密钥、不带个人信息，串行限速。"""
import json, os, sys, time, hashlib, datetime as dt, urllib.request, urllib.parse

RAW = sys.argv[1]
ONLY = sys.argv[sys.argv.index("--only") + 1] if "--only" in sys.argv else None
P = os.path.join(RAW, "prices"); os.makedirs(P, exist_ok=True)
MAN = os.path.join(os.path.dirname(os.path.abspath(RAW)), "inputs-manifest.json")
UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36"
man = json.load(open(MAN)) if os.path.exists(MAN) else {}


def now(): return dt.datetime.now(dt.UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def get(url, headers=None, tries=6, wait=30):
    h = {"User-Agent": UA, **(headers or {})}
    for t in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=h), timeout=60) as r:
                return r.read()
        except Exception as e:
            print("retry", t, url[:80], e, flush=True); time.sleep(wait * (t + 1))
    raise SystemExit("failed " + url)


def save(name, data, url, rows, first, last, extra=None):
    fn = os.path.join(P, name); open(fn, "wb").write(data)
    man[name] = {"url": url, "fetched_at": now(), "rows": rows, "first": first, "last": last,
                 "sha256": hashlib.sha256(data).hexdigest(), **(extra or {})}
    json.dump(man, open(MAN, "w"), ensure_ascii=False, indent=1)
    print(name, rows, first, last, flush=True)


if ONLY in (None, "hibor"):
    recs, off = [], 0
    base = "https://api.hkma.gov.hk/public/market-data-and-statistics/daily-monetary-statistics/daily-figures-interbank-liquidity"
    while True:
        q = urllib.parse.urlencode({"pagesize": 1000, "offset": off, "from": "2012-01-01", "to": "2026-11-27", "sortby": "end_of_date", "sortorder": "asc"})
        d = json.loads(get(base + "?" + q, {"User-Agent": "research-script/0.1"}))
        rr = d["result"]["records"]; recs += [{"date": r["end_of_date"], "hibor_fixing_1m": r.get("hibor_fixing_1m")} for r in rr]
        if len(rr) < 1000: break
        off += 1000; time.sleep(1.5)
    data = json.dumps(recs, ensure_ascii=False).encode()
    save("hkma-hibor-1m.json", data, base + "?from=2012-01-01&to=2026-11-27&sortby=end_of_date&sortorder=asc&pagesize=1000&offset={0,1000,…}",
         len(recs), recs[0]["date"], recs[-1]["date"], {"null_hibor_1m": sum(1 for r in recs if r["hibor_fixing_1m"] is None)})

if ONLY in (None, "em"):
    for fq in (0, 2):
        url = ("https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=116.02800&klt=101&fqt=%d&beg=20120101&end=20261128"
               "&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56,f57" % fq)
        data = get(url, {"Referer": "https://quote.eastmoney.com/"}); k = json.loads(data)["data"]["klines"]
        save(f"em-2800-fqt{fq}.json", data, url, len(k), k[0][:10], k[-1][:10], {"note": "fqt0 不复权；fqt2 后复权（加法调整，只用来推出每股分红）"})
        time.sleep(3)

if ONLY in (None, "yahoo"):
    url = ("https://query2.finance.yahoo.com/v8/finance/chart/2800.HK?period1=1325376000&period2=1796256000&interval=1d"
           "&events=div%7Csplit&includeAdjustedClose=true")
    data = get(url, {"Accept": "application/json"}, tries=8, wait=60)
    r = json.loads(data)["chart"]["result"][0]; ts = r["timestamp"]
    f = lambda x: dt.datetime.fromtimestamp(x, dt.UTC).strftime("%Y-%m-%d")
    save("yahoo-2800HK.json", data, url, len(ts), f(ts[0]), f(ts[-1]), {"dividends": len(r.get("events", {}).get("dividends", {}))})
