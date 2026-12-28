"""Snapshot each period directly, without seeding the request from today's stocks."""

import gzip
import hashlib
import json
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import requests

HERE = Path(__file__).resolve().parent
DATES = [
    f"{y}-{m}"
    for y in range(2010, 2024)
    for m in ("06-30", "12-31")
    if "2010-12-31" <= f"{y}-{m}" <= "2023-06-30"
]
URL = "https://datacenter-web.eastmoney.com/api/data/v1/get"
KEYS = "SECURITY_CODE,REPORT_DATE,SECUCODE,ORG_TYPE,HOULD_NUM,TOTAL_SHARES,HOLD_VALUE,FREESHARES_RATIO,TOTALSHARES_RATIO"


def get(period, page, cache):
    q = {
        "reportName": "RPT_MAIN_ORGHOLD",
        "columns": KEYS,
        "pageSize": 500,
        "pageNumber": page,
        "filter": f"""(REPORT_DATE='{period}')(ORG_TYPE="01")""",
        "source": "WEB",
        "client": "WEB",
        "sortColumns": "SECURITY_CODE",
        "sortTypes": "1",
    }
    path = cache / f"{period}-{page}.json"
    if not path.exists():
        for i in range(5):
            try:
                time.sleep(0.5 + 2 * i)
                r = requests.get(
                    URL,
                    params=q,
                    headers={
                        "Referer": "https://data.eastmoney.com/",
                        "User-Agent": "Mozilla/5.0",
                    },
                    timeout=25,
                )
                r.raise_for_status()
                if not r.json().get("success"):
                    raise ValueError(r.text[:140])
                path.write_bytes(r.content)
                break
            except (requests.RequestException, ValueError):
                if i == 4:
                    raise
    raw = path.read_bytes()
    d = json.loads(raw)["result"]
    return {**d, "hash": hashlib.sha256(raw).hexdigest()}


def fetch(period, cache):
    pages = [get(period, 1, cache)]
    pages.extend(get(period, i, cache) for i in range(2, pages[0]["pages"] + 1))
    rows = [r for v in pages for r in v["data"]]
    assert len(rows) > 0 and all(p["count"] == len(rows) for p in pages)
    assert all(r["REPORT_DATE"][:10] == period and r["ORG_TYPE"] == "01" for r in rows)
    assert len({r["SECUCODE"] for r in rows}) == len(rows)
    print(period, len(rows), flush=True)
    return {
        "period": period,
        "n": len(rows),
        "hashes": [v["hash"] for v in pages],
        "rows": rows,
    }


if __name__ == "__main__":
    cache = Path(sys.argv[1])
    cache.mkdir(exist_ok=True, parents=True)
    with ThreadPoolExecutor(3) as pool:
        result = list(pool.map(lambda p: fetch(p, cache), DATES))
    (HERE / "funds.json.gz").write_bytes(
        gzip.compress(json.dumps(result, separators=(",", ":")).encode(), mtime=0)
    )
