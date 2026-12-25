import gzip
import hashlib
import json
import os
import re
import subprocess
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlencode

HERE = Path(__file__).resolve().parent
CACHE = Path(os.getenv("ALL189_CACHE", "/tmp/allot189"))
CACHE.mkdir(exist_ok=True)
FROM, END = "2017-09-08", "2023-08-01"
DC = "https://datacenter-web.eastmoney.com/api/data/v1/get"
CN = "https://www.cninfo.com.cn/new/hisAnnouncement/query"


def get(url, p, post=False):
    s = urlencode(p)
    f = CACHE / hashlib.sha256((url + s).encode()).hexdigest()
    if not f.exists():
        for delay in [1.8, 5, 12]:
            time.sleep(delay)
            try:
                args = ["-d", s, url] if post else [url + "?" + s]
                b = subprocess.check_output(
                    ["curl", "--compressed", "-fsSL", "--max-time", "25", "-A", "Mozilla/5.0", *args]
                )
                z = json.loads(b)
                assert z.get("result") or z.get("announcements") or z.get("totalAnnouncement") == 0
                f.write_bytes(b)
                break
            except (subprocess.CalledProcessError, ValueError, AssertionError) as exc:
                print(exc, flush=True)
        else:
            raise RuntimeError(f"No usable response from {url}, page {p.get('pageNum')}")
    raw = f.read_bytes()
    return json.loads(raw), {"url": url, "params": p, "sha": hashlib.sha256(raw).hexdigest()}


def issue():
    rows = []
    sources = []
    cols = "SECURITY_CODE,CONVERT_STOCK_CODE,PUBLIC_START_DATE,SECURITY_START_DATE,FIRST_PER_PREPLACING,LISTING_DATE,ISSUE_PRICE,PAR_VALUE,INITIAL_TRANSFER_PRICE,ISSUE_TYPE"
    for n in range(1, 20):
        p = {
            "reportName": "RPT_BOND_CB_LIST",
            "columns": cols,
            "sortColumns": "SECURITY_CODE",
            "sortTypes": "1",
            "filter": f"(PUBLIC_START_DATE>='{FROM}')(PUBLIC_START_DATE<='{END}')",
            "pageSize": 500,
            "pageNumber": n,
        }
        z, meta = get(DC, p)
        r = z["result"]
        rows += r["data"]
        sources.append(meta)
        if n >= r["pages"]:
            break
    assert len(rows) == r["count"] == len({a["SECURITY_CODE"] for a in rows})
    return {"rows": rows, "sources": sources}


def chosen(day):
    return int(hashlib.sha256(day.encode()).hexdigest()[:2], 16) < 32


def titles():
    rows = {}
    sources = []
    issues = json.loads(gzip.decompress((HERE / "issues.json.gz").read_bytes()))["rows"]
    days = sorted(
        {x["SECURITY_START_DATE"][:10] for x in issues if chosen(x["SECURITY_START_DATE"][:10])}
    )
    for j, d in enumerate(days):
        lo = (datetime.fromisoformat(d) - timedelta(days=5)).date().isoformat()
        for n in range(1, 10):
            p = {
                "pageNum": n,
                "pageSize": 30,
                "column": "szse",
                "tabName": "fulltext",
                "plate": "",
                "stock": "",
                "category": "",
                "trade": "",
                "seDate": lo + "~" + d,
                "sortName": "",
                "sortType": "",
                "isHLtitle": "true",
                "searchkey": "可转换公司债券发行公告",
            }
            z, meta = get(CN, p, True)
            sources.append(meta)
            for a in z["announcements"] or []:
                day = (
                    datetime.fromtimestamp(a["announcementTime"] / 1000, timezone(timedelta(hours=8)))
                    .date()
                    .isoformat()
                )
                assert lo <= day <= d
                rows[a["announcementId"]] = {
                    "date": day,
                    "code": a["secCode"],
                    "id": a["announcementId"],
                    "path": a["adjunctUrl"],
                    "title": re.sub(r"</?em>|\s", "", a["announcementTitle"]),
                }
            print(j + 1, len(days), d, n, z["totalAnnouncement"], flush=True)
            if n * 30 >= z["totalAnnouncement"]:
                break
    return {
        "rows": [a for a in rows.values() if re.search("债券之?发行公告", a["title"])],
        "sources": sources,
    }


def write(k, x):
    (HERE / (k + ".json.gz")).write_bytes(
        gzip.compress(json.dumps(x, ensure_ascii=False, separators=(",", ":")).encode(), mtime=0)
    )


if __name__ == "__main__":
    write("issues", issue())
    write("titles", titles())
