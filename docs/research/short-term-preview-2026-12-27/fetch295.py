"""Archive CNINFO title searches by reporting month, subdividing unstable pages."""

import calendar
import gzip
import hashlib
import json
import re
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import requests

HERE = Path(__file__).resolve().parent
CACHE = Path("/tmp/bw295/month")
CACHE.mkdir(parents=True, exist_ok=True)
KEY = "业绩预增"
CN = timezone(timedelta(hours=8))
URL = "https://www.cninfo.com.cn/new/hisAnnouncement/query"


def get(a, b, i):
    params = {
        "pageNum": i,
        "pageSize": 30,
        "column": "szse",
        "tabName": "fulltext",
        "plate": "",
        "stock": "",
        "category": "",
        "trade": "",
        "seDate": f"{a}~{b}",
        "sortName": "",
        "sortType": "",
        "isHLtitle": "true",
        "searchkey": KEY,
    }
    path = CACHE / f"{a}_{b}_{i}.json"
    if not path.exists():
        for n in range(5):
            try:
                time.sleep(0.75)
                r = requests.post(
                    URL, data=params, headers={"User-Agent": "Mozilla/5.0"}, timeout=20
                )
                r.raise_for_status()
                z = r.json()
                assert z["totalAnnouncement"] >= 0
                path.write_bytes(r.content)
                break
            except (ValueError, requests.RequestException, KeyError, AssertionError):
                if n == 4:
                    raise
                time.sleep(n + 1)
    data = path.read_bytes()
    v = json.loads(data)
    rows = []
    for r in v["announcements"] or []:
        stamp = datetime.fromtimestamp(r["announcementTime"] / 1000, CN)
        assert a <= stamp.date() <= b
        rows.append(
            {
                "code": r["secCode"],
                "id": r["announcementId"],
                "title": re.sub(r"</?em>|\s", "", r["announcementTitle"]),
                "stamp": stamp.isoformat(),
                "path": r["adjunctUrl"],
            }
        )
    return {
        "count": v["totalAnnouncement"],
        "hash": hashlib.sha256(data).hexdigest(),
        "rows": rows,
    }


def download(a, b):
    pages = [get(a, b, 1)]
    count = pages[0]["count"]
    for i in range(2, (count + 29) // 30 + 1):
        pages.append(get(a, b, i))
        if pages[-1]["count"] != count:
            break
    rows = [r for p in pages for r in p["rows"]]
    unique = len({r["id"] for r in rows})
    if (
        unique != len(rows) or unique != count or pages[-1]["count"] != count
    ) and a < b:
        mid = a + (b - a) // 2
        print("split", a, b, count, unique, flush=True)
        return download(a, mid) + download(mid + timedelta(days=1), b)
    print(a, b, count, len(rows), unique, flush=True)
    return [
        {
            "a": str(a),
            "b": str(b),
            "counts": [p["count"] for p in pages],
            "hashes": [p["hash"] for p in pages],
            "rows": rows,
        }
    ]


def month(pair):
    y, m = pair
    groups = download(date(y, m, 1), date(y, m, calendar.monthrange(y, m)[1]))
    file = CACHE / f"{y}_{m}_complete"
    file.write_text(json.dumps(groups, ensure_ascii=False))
    return groups


if __name__ == "__main__":
    periods = [
        (y, m) for y in range(2010, 2024) for m in (1, 4, 7, 10) if (y, m) <= (2023, 7)
    ]
    with ThreadPoolExecutor(4) as pool:
        data = [g for z in pool.map(month, periods) for g in z]
    (HERE / "announcements.json.gz").write_bytes(
        gzip.compress(json.dumps(data, ensure_ascii=False).encode(), mtime=0)
    )
