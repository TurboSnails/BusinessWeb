"""Public HKEX titles. Cache only the same two literal searches each year."""

import gzip
import hashlib
import json
import re
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from pathlib import Path
from urllib.parse import urlencode

HERE = Path(__file__).resolve().parent
PREV = HERE.parent / "short-term-gap-hk-2026-12-25"
sys.path.insert(0, str(PREV))
# isort: split
import exchange184 as old

KEYS = ["POSITIVE PROFIT ALERT", "profit warning"]


def get(q):
    yr, title = q
    lo = str(yr) + "0101"
    hi = min(str(yr) + "1231", "20230811")
    params = {
        "sortDir": 0,
        "sortByOptions": "DateTime",
        "category": 0,
        "market": "SEHK",
        "stockId": -1,
        "documentType": -1,
        "fromDate": lo,
        "toDate": hi,
        "title": title,
        "searchType": 1,
        "t1code": 10000,
        "t2Gcode": -2,
        "t2code": -2,
        "rowRange": 5000,
        "lang": "E",
    }
    url = old.SITE + "?" + urlencode(params)
    raw = old.fetch(url)
    v = json.loads(raw)
    rows = json.loads(v["result"]) or []
    assert not v["hasNextRow"] and len(rows) == int(v["recordCnt"]) == len(
        {r["NEWS_ID"] for r in rows}
    )
    data = []
    for r in rows:
        stamp = datetime.strptime(r["DATE_TIME"], "%d/%m/%Y %H:%M")
        assert lo <= stamp.strftime("%Y%m%d") <= hi
        data.append(
            [
                stamp.isoformat(" ", timespec="minutes"),
                re.findall(r"\d{5}", r["STOCK_CODE"]),
                r["NEWS_ID"],
                r["FILE_LINK"],
                r["TITLE"],
            ]
        )
    print(yr, title, len(data), flush=True)
    return {
        "url": url,
        "sha": hashlib.sha256(raw).hexdigest(),
        "key": title,
        "year": yr,
        "n": len(data),
        "rows": data,
    }


if __name__ == "__main__":
    old.CACHE = Path(sys.argv[1])
    old.CACHE.mkdir(exist_ok=True, parents=True)
    with ThreadPoolExecutor(3) as p:
        data = list(p.map(get, [(yr, k) for yr in range(2009, 2024) for k in KEYS]))
    (HERE / "alerts.json.gz").write_bytes(
        gzip.compress(
            json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode(),
            mtime=0,
        )
    )
