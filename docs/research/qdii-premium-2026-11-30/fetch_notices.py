"""L-112 补充取数（SPEC 冻结前运行）：050025 与申购限制有关的公告全文，抽取 A 类代销渠道单日限额。
公告列表来自 inputs.json.gz 的 notice_050025；正文来自天天基金公告正文接口。通用 User-Agent，串行限速。
用法：<venv python> fetch_notices.py → notices.json.gz（公告日期、标题、ID、正文、抽取结果）"""
import datetime as dt
import gzip
import hashlib
import json
import re
import ssl
import time
import urllib.request
from pathlib import Path

import certifi

HERE = Path(__file__).resolve().parent
CTX = ssl.create_default_context(cafile=certifi.where())
D = json.loads(gzip.open(HERE / "inputs.json.gz").read())
URL = "https://np-cnotice-fund.eastmoney.com/api/content/ann?client_source=web_fund&show_all=1&art_code=%s"


def get(url, tries=4):
    for t in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"}),
                                        timeout=30, context=CTX) as r:
                return r.read()
        except Exception as e:  # noqa: BLE001
            print("retry", t, e, flush=True)
            time.sleep(5 * (t + 1))
    return None


pat = re.compile(r"大额|暂停申购|恢复申购|暂停.*申购")
sel = [r for r in D["notice_050025"] if pat.search(r[1]) and "节假日" not in r[1] and "联接" in r[1] or
       (pat.search(r[1]) and "博时标普500：关于" in r[1])]
out = []
for date, title, aid in sel:
    raw = get(URL % aid)
    txt = ""
    if raw:
        try:
            txt = json.loads(raw).get("data", {}).get("notice_content", "") or ""
        except Exception:  # noqa: BLE001
            txt = ""
    t = re.sub(r"\s+", "", txt)
    # A 类（或未分类时的全部份额）通过代销机构的单日单账户限额
    lim = None
    m = re.search(r"代销机构[^。]*?(?:A类|A类人民币|人民币A类)?[^。]*?不(?:应)?超过([\d,.]+)(万)?元", t)
    if m:
        lim = float(m.group(1).replace(",", "")) * (10000 if m.group(2) else 1)
    else:
        m = re.search(r"单日每个基金账户[^。]*?不(?:应)?超过([\d,.]+)(万)?元", t)
        if m:
            lim = float(m.group(1).replace(",", "")) * (10000 if m.group(2) else 1)
    m0 = re.search(r"(?:暂停大额申购|恢复大额申购|暂停申购|恢复申购)起始日(\d{4})年(\d{1,2})月(\d{1,2})日", t)
    start = "%s-%02d-%02d" % (m0.group(1), int(m0.group(2)), int(m0.group(3))) if m0 else None
    out.append({"date": date, "title": title, "id": aid, "chars": len(txt), "start": start,
                "limit_daily_yuan_first_match": lim, "text": txt})
    print(date, start, lim, title[-40:], flush=True)
    time.sleep(1.0)

blob = json.dumps(out, ensure_ascii=False, separators=(",", ":")).encode()
with gzip.GzipFile(HERE / "notices.json.gz", "wb", mtime=0) as f:
    f.write(blob)
print("sha256", hashlib.sha256(blob).hexdigest(), "n", len(out), dt.datetime.now(dt.UTC).isoformat())
