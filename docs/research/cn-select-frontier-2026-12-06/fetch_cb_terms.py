"""L-137 取数：可转债发行条款（到期赎回价、有条件赎回触发比例、票面利率表、起息日）。

来源：东方财富数据中心 RPT_BOND_CB_LIST（与 L-093 同一张表，columns=ALL），只保留发行时就确定的条款字段
（募集说明书里的到期赎回条款 / 有条件赎回条款 / 利率说明），不保留任何事后字段（摘牌日、强赎执行等）用于信号。
输出：本目录 inputs-cb-terms.json（只取数，不计算任何收益）。
"""
import hashlib
import json
import pathlib
import time
from datetime import datetime, timezone

import requests

HERE = pathlib.Path(__file__).resolve().parent
URL = ("https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_BOND_CB_LIST&columns=ALL"
       "&pageSize=500&pageNumber={}&sortColumns=SECURITY_CODE&sortTypes=1")
KEEP = ["SECURITY_CODE", "VALUE_DATE", "INTEREST_RATE_EXPLAIN", "REDEEM_CLAUSE", "PAR_VALUE", "LISTING_DATE"]
rows, page = [], 1
while True:
    d = requests.get(URL.format(page), headers={"User-Agent": "Mozilla/5.0"}, timeout=30).json()
    data = (d.get("result") or {}).get("data") or []
    rows += [{k: r.get(k) for k in KEEP} for r in data]
    if page >= (d["result"].get("pages") or 1):
        break
    page += 1
    time.sleep(1)
blob = json.dumps(rows, ensure_ascii=False, sort_keys=True)
(HERE / "inputs-cb-terms.json").write_text(json.dumps({
    "source": URL.split("&pageSize")[0], "fetched_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    "rows": len(rows), "sha256": hashlib.sha256(blob.encode()).hexdigest(), "data": rows,
}, ensure_ascii=False))
print(len(rows))
