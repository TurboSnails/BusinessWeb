"""L-111 补充取数（CLARIFY-1）：港币兑人民币中间价（国家外汇管理局「人民币汇率中间价」查询页，逐年取；
中国外汇交易中心接口试取一次后返回 403，未用）。
用途：基金净值的估值汇率通常是人民币汇率中间价；中证人民币版指数（H20915）的换算汇率与中间价逐年差异较大，
补一个「H20914 × 中间价」的基准，与基金估值口径一致。只带通用 User-Agent 与站内 Referer。
用法：python3 -I fetch_fx.py → inputs-fx.json.gz + inputs-fx-manifest.json"""
import datetime as dt
import gzip
import hashlib
import json
import os
import re
import time
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36"
END = "2026-11-27"


def fetch(start, end):
    url = "https://www.safe.gov.cn/AppStructured/hlw/RMBQuery.do"
    body = f"startDate={start}&endDate={end}&queryYN=true".encode()
    for t in range(5):
        try:
            req = urllib.request.Request(url, data=body, headers={"User-Agent": UA, "Referer": url})
            with urllib.request.urlopen(req, timeout=30) as r:
                return url, r.read().decode("utf-8", "ignore")
        except Exception as e:  # noqa: BLE001
            print("retry", t, e)
            time.sleep(3 * (t + 1))
    raise SystemExit("failed " + start)


rows, urls, headers = {}, [], set()
for y in range(2012, 2027):
    url, s = fetch(f"{y}-01-01", f"{y}-12-31")
    t = re.sub(r"&nbsp;|-->", " ", re.sub(r"<[^>]+>", " ", s))
    t = re.sub(r"\s+", " ", t)
    i = t.find("人民币汇率中间价列表 日期")
    hdr = t[i:i + 400].split(" ")[2:6]
    headers.add(" ".join(hdr))
    assert hdr[3] == "港元", hdr
    for m in re.finditer(r"(\d{4}-\d{2}-\d{2}) ([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+)", t[i:]):
        if m.group(1) <= END:
            rows[m.group(1)] = float(m.group(5)) / 100.0
    urls.append(url + f" startDate={y}-01-01&endDate={y}-12-31")
    print(y, len(rows), flush=True)
    time.sleep(1.5)
data = {"safe_hkdcny_mid": [[k, rows[k]] for k in sorted(rows)]}
blob = json.dumps(data, separators=(",", ":"), sort_keys=True).encode()
with gzip.GzipFile(os.path.join(HERE, "inputs-fx.json.gz"), "wb", mtime=0) as fh:
    fh.write(blob)
man = {"safe_hkdcny_mid": {"url_example": urls[0], "requests": len(urls), "rows": len(rows),
                            "first": min(rows), "last": max(rows),
                            "fetched_at": dt.datetime.now(dt.UTC).strftime("%Y-%m-%dT%H:%M:%SZ"),
                            "headers_seen": sorted(headers), "note": "人民币汇率中间价 HKD/CNY（页面为 100 港元兑人民币，已除以 100），国家外汇管理局"},
       "_file": {"inputs-fx.json.gz_sha256_uncompressed": hashlib.sha256(blob).hexdigest()}}
json.dump(man, open(os.path.join(HERE, "inputs-fx-manifest.json"), "w"), ensure_ascii=False, indent=1)
print(man)
