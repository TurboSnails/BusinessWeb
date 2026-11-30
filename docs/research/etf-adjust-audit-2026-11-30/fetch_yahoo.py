"""L-095 K2 补取（CLARIFY-1 第 4 条）：主取数时 Yahoo 返回 HTTP 429，这里单独补取 4 只的 adjclose 与分红事件。
输出：inputs-yahoo.json.gz（{symbol: {rows: [[日期, close, adjclose]], dividends: [[除息日, 金额]]}}）。用法：python3 -I fetch_yahoo.py"""
import gzip
import hashlib
import json
import os
import time

import datetime as dt
import urllib.request


def yahoo(sym):
    # query1 在主取数时返回 429，改用同源的 query2 域名（返回格式相同）
    url = f"https://query2.finance.yahoo.com/v8/finance/chart/{sym}?period1=1262304000&period2=1796083200&interval=1d&events=div%2Csplit"
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0", "Referer": "https://finance.yahoo.com/"})
    j = json.loads(urllib.request.urlopen(req, timeout=30).read())
    r = j["chart"]["result"][0]
    q = r["indicators"]["quote"][0]
    adj = r["indicators"]["adjclose"][0]["adjclose"]
    tz = dt.timezone(dt.timedelta(hours=8))
    rows = [[dt.datetime.fromtimestamp(t, tz).strftime("%Y-%m-%d"), c, a] for t, c, a in zip(r["timestamp"], q["close"], adj) if c is not None and a is not None]
    divs = sorted([[dt.datetime.fromtimestamp(int(v["date"]), tz).strftime("%Y-%m-%d"), v["amount"]] for v in r.get("events", {}).get("dividends", {}).values()])
    return url, {"rows": rows, "dividends": divs}


HERE = os.path.dirname(os.path.abspath(__file__))
out, man = {}, {}
for s in ["510300.SS", "510880.SS", "159915.SZ", "512890.SS"]:
    for t in range(4):
        try:
            url, y = yahoo(s)
            out[s] = y
            man[s] = {"url": url, "rows": len(y["rows"]), "dividends": len(y["dividends"])}
            break
        except Exception as e:  # noqa: BLE001
            man[s] = {"error": str(e)[:160]}
            time.sleep(20 * (t + 1))
    time.sleep(5)
blob = gzip.compress(json.dumps(out, sort_keys=True).encode(), mtime=0)
open(os.path.join(HERE, "inputs-yahoo.json.gz"), "wb").write(blob)
man["_file"] = {"sha256": hashlib.sha256(blob).hexdigest()}
json.dump(man, open(os.path.join(HERE, "inputs-yahoo-manifest.json"), "w"), ensure_ascii=False, indent=1)
print(json.dumps(man, ensure_ascii=False)[:600])
