"""Single-page CNINFO coverage. Split large intervals rather than relying on changing offsets."""

import hashlib
import json
import re
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta
from pathlib import Path

HERE = Path(__file__).resolve().parent
PRIOR = HERE.parent / "short-term-cb-decisions-2026-12-25"
sys.path.insert(0, str(PRIOR))
# isort: split
import fetch209 as f

CACHE = Path("/tmp/L231")
f.f.CACHE = CACHE
KEYS = ["减持 可转换公司债券", "减持 转债", "减持 可转债"]


def split(start, end, key, mode="base", page=1):
    p = {
        "pageNum": page,
        "pageSize": 30,
        "column": "szse",
        "tabName": "fulltext",
        "plate": "",
        "stock": "",
        "category": "",
        "trade": "",
        "seDate": start + "~" + end,
        "sortName": "",
        "sortType": "",
        "isHLtitle": "true",
        "searchkey": key,
    }
    if not (
        CACHE / (hashlib.sha256(f.f.urlencode(p).encode()).hexdigest() + ".json")
    ).exists():
        time.sleep(0.45)
    raw = f.f.load(f.f.BASE, p).read_bytes()
    z = json.loads(raw)
    n = z["totalAnnouncement"]
    rows = []
    for v in z["announcements"] or []:
        d = datetime.fromtimestamp(v["announcementTime"] / 1000, f.CN)
        assert start <= str(d.date()) <= end
        rows.append(
            {
                "stock": v["secCode"],
                "id": v["announcementId"],
                "title": re.sub(r"</?em>|\s", "", v["announcementTitle"]),
                "stamp": d.isoformat(),
                "path": v["adjunctUrl"],
            }
        )
    assert page > 1 or min(n, 30) == len(rows)
    print(key, start, end, n, flush=True)
    pages = [
        {
            "page": page,
            "mode": mode,
            "total": n,
            "start": start,
            "end": end,
            "key": key,
            "sha256": hashlib.sha256(raw).hexdigest(),
            "rows": rows,
        }
    ]
    if n > 30 and page == 1:
        a, b = date.fromisoformat(start), date.fromisoformat(end)
        assert a < b
        mid = a + (b - a) // 2
        pages.extend(split(start, str(mid), key, mode))
        pages.extend(split(str(mid + timedelta(days=1)), end, key, mode))
    return pages


def collect(key):
    out = split("2018-01-01", "2026-10-31", key)
    if key == KEYS[0]:
        dates = [
            "2020-12-01",
            "2021-01-01",
            "2021-02-01",
            "2021-03-01",
            "2021-04-01",
            "2021-05-01",
        ]
        for i, start in enumerate(dates[:-1]):
            end = date.fromisoformat(dates[i + 1]) - timedelta(days=1)
            out.extend(split(start, str(end), key, "audit"))
        for start, end, count in [
            ("2019-08-30", "2020-03-17", 128),
            ("2020-03-18", "2022-06-01", 346),
        ]:
            for page in range(2, 1 + (count + 29) // 30):
                out.extend(split(start, end, key, "extra", page))
    return out


def main():
    CACHE.mkdir(exist_ok=True)
    with ThreadPoolExecutor(3) as pool:
        out = [v for pages in pool.map(collect, KEYS) for v in pages]
    f.write(HERE / "titles.json.gz", out)
    print(len(out), sum(len(t["rows"]) for t in out))


if __name__ == "__main__":
    main()
