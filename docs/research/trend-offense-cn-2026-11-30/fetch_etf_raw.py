"""L-088 补充取数（CLARIFY-1）：ETF 东财不复权（fqt=0）与前复权（fqt=1）日线成对快照，用来还原按比例复权的含息净值。
原因：东财 / 腾讯的「前复权」是**减法**复权（早期价格减去之后累计分红），早年百分比涨跌被放大（510300 2013 年对沪深 300 全收益的 β 约 1.49、
510880 出现单日 +34%），不能直接当含息收益用。只用于 ETF 描述性对照，不影响 C1 / C2 的门槛判定（门槛只用中证 / 国证指数）。
用法：python3 -I fetch_etf_raw.py <输出目录>  → inputs-etf.json.gz、inputs-etf-manifest.json"""
import json, os, sys, time, gzip, hashlib, datetime as dt, urllib.request

OUT = sys.argv[1]
END = "20261127"
CODES = ["510300", "510880", "159915", "512100", "510500", "588000", "512480", "512880"]
data, man = {}, {}


def get(url):
    for t in range(5):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0", "Referer": "https://quote.eastmoney.com/"})
            with urllib.request.urlopen(req, timeout=60) as r:
                return r.read()
        except Exception as e:  # noqa: BLE001
            print("retry", t, e, flush=True)
            time.sleep(8 * (t + 1))
    raise SystemExit("failed " + url)


for code in CODES:
    for fqt in (0, 1):
        secid = ("1." if code.startswith("5") else "0.") + code
        url = ("https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=%s&klt=101&fqt=%d&beg=20100101&end=%s"
               "&fields1=f1,f2,f3&fields2=f51,f52,f53&lmt=10000" % (secid, fqt, END))
        j = json.loads(get(url))
        if j.get("rc") != 0 or str(j["data"]["code"]) != code:
            raise SystemExit("bad " + code)
        rows = [[x.split(",")[0], float(x.split(",")[1]), float(x.split(",")[2])] for x in j["data"]["klines"]]
        key = f"{code}_fqt{fqt}"
        data[key] = rows
        man[key] = {"url": url, "fetched_at": dt.datetime.now(dt.UTC).strftime("%Y-%m-%dT%H:%M:%SZ"), "rows": len(rows),
                    "first": rows[0][0], "last": rows[-1][0]}
        print(key, len(rows), rows[0][0], rows[-1][0], flush=True)
        time.sleep(2)
blob = gzip.compress(json.dumps(data, sort_keys=True).encode(), mtime=0)
open(os.path.join(OUT, "inputs-etf.json.gz"), "wb").write(blob)
man["_file"] = {"sha256": hashlib.sha256(blob).hexdigest()}
json.dump(man, open(os.path.join(OUT, "inputs-etf-manifest.json"), "w"), ensure_ascii=False, indent=1)
