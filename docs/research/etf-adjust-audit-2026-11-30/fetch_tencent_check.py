"""L-095 K3：腾讯 fqkline 的 qfq / hfq 是否与东财同为减法 / 加法复权（只取 510300、510880 两只，2010 年起，截至 2026-11-27）。
输出：inputs-tencent.json.gz（{code_adj: [[日期, 开, 收], ...]}）与 inputs-tencent-manifest.json。用法：python3 -I fetch_tencent_check.py"""
import datetime as dt
import gzip
import hashlib
import json
import os
import time
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36"
out, man = {}, {}
for code in ("510300", "510880"):
    sym = "sh" + code
    for adj in ("qfq", "hfq"):
        rows = {}
        for y in range(2010, 2027, 3):
            stop = min(f"{y + 2}-12-31", "2026-11-27")
            url = f"https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param={sym},day,{y}-01-01,{stop},1000,{adj}"
            req = urllib.request.Request(url, headers={"User-Agent": UA, "Referer": "https://gu.qq.com/"})
            j = json.loads(urllib.request.urlopen(req, timeout=30).read())
            node = j["data"][sym]
            for r in node.get(adj + "day") or node.get("day") or []:
                rows[r[0]] = [r[0], float(r[1]), float(r[2])]
            time.sleep(1.0)
        out[f"{code}_{adj}"] = sorted(rows.values())
        man[f"{code}_{adj}"] = {"url_pattern": f"https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param={sym},day,<Y>-01-01,<Y+2>-12-31,1000,{adj}",
                                "rows": len(rows), "fetched_at": dt.datetime.now(dt.UTC).strftime("%Y-%m-%dT%H:%M:%SZ")}
blob = gzip.compress(json.dumps(out, sort_keys=True).encode(), mtime=0)
open(os.path.join(HERE, "inputs-tencent.json.gz"), "wb").write(blob)
man["_file"] = {"sha256": hashlib.sha256(blob).hexdigest()}
json.dump(man, open(os.path.join(HERE, "inputs-tencent-manifest.json"), "w"), ensure_ascii=False, indent=1)
print(man)
