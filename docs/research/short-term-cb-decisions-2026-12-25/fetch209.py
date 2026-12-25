"""Query CNINFO by public title stem, splitting date ranges at pagination limits."""

import hashlib
import json
import re
import sys
import time
from datetime import date, datetime, timedelta, timezone

from quotes209 import CACHE, HERE, write

sys.path.insert(0, str(HERE.parent / "short-term-cb-supply-2026-12-25"))
import fetch197 as f

f.CACHE = CACHE
WORDS = ["不提前赎回", "提议向下修正", "不向下修正"]
CN = timezone(timedelta(hours=8))


def query(start, end, key):
    rows = []
    proof = []
    for page in range(1, 19):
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
        time.sleep(0.45)
        raw = f.load(f.BASE, p).read_bytes()
        z = json.loads(raw)
        if page == 1:
            n = z["totalAnnouncement"]
            if n >= 480:
                a, b = date.fromisoformat(start), date.fromisoformat(end)
                mid = a + (b - a) // 2
                return query(start, str(mid), key) + query(
                    str(mid + timedelta(days=1)), end, key
                )
        assert n == z["totalAnnouncement"]
        proof.append(hashlib.sha256(raw).hexdigest())
        for v in z["announcements"] or []:
            title = re.sub(r"</?em>|\s", "", v["announcementTitle"])
            d = datetime.fromtimestamp(v["announcementTime"] / 1000, CN)
            assert start <= str(d.date()) <= end
            rows.append(
                {
                    "stock": v["secCode"],
                    "id": v["announcementId"],
                    "title": title,
                    "stamp": d.isoformat(),
                    "path": v["adjunctUrl"],
                }
            )
        if len(rows) >= n:
            break
    print(key, start, end, n, len(rows), len({v["id"] for v in rows}), flush=True)
    assert len(rows) == n
    return [
        {"start": start, "end": end, "key": key, "sha256": proof, "n": n, "rows": rows}
    ]


def main():
    CACHE.mkdir(exist_ok=True)
    out = []
    for key in WORDS:
        for year in range(2018, 2027):
            out += query(
                str(year) + "-01-01", min(str(year) + "-12-31", "2026-10-31"), key
            )
            write(CACHE / "partial.gz", out)
    write(HERE / "notices.json.gz", out)


if __name__ == "__main__":
    main()
