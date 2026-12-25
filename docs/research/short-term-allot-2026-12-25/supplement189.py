"""Recover omitted titles for the predetermined sample without changing dates or membership."""

from fetch189 import CN, get, write
from pdf189 import HERE, extract, gzip, json, match, re, sample


def additional():
    old = json.loads(gzip.decompress((HERE / "titles.json.gz").read_bytes()))["rows"]
    old = match(old)
    cal = json.loads(gzip.decompress((HERE / "events.json.gz").read_bytes()))["days"]
    pending = sorted({r["SECURITY_START_DATE"][:10] for r in sample() if r["SECURITY_CODE"] not in old})
    sources = []
    more = {}
    for d in pending:
        lo = cal[cal.index(d) - 1]
        needed = {
            r["CONVERT_STOCK_CODE"]
            for r in sample()
            if r["SECURITY_START_DATE"][:10] == d and r["SECURITY_CODE"] not in old
        }
        for word in ["可转换公司债券", "发行公告"]:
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
                    "seDate": lo + "~" + lo,
                    "sortName": "",
                    "sortType": "",
                    "isHLtitle": "true",
                    "searchkey": word,
                }
                z, meta = get(CN, p, True)
                sources.append(meta)
                for r in z["announcements"] or []:
                    if r["secCode"] not in needed:
                        continue
                    title = re.sub(r"</?em>|\s", "", r["announcementTitle"])
                    if not re.search("(?:债券|可转债)之?发行公告", title):
                        continue
                    a = {
                        "date": lo,
                        "code": r["secCode"],
                        "title": title,
                        "id": r["announcementId"],
                        "path": r["adjunctUrl"],
                    }
                    assert lo in r["adjunctUrl"]
                    more[a["id"]] = a
                    needed.remove(a["code"])
                    print(lo, a["code"], title, flush=True)
                    extract(a)
                if not needed or 30 * n >= z["totalAnnouncement"]:
                    break
            if not needed:
                break
    # 江苏国泰 published on a Saturday, outside the previous session.
    p = {
        "pageNum": 1,
        "pageSize": 30,
        "column": "szse",
        "tabName": "fulltext",
        "plate": "",
        "stock": "",
        "category": "",
        "trade": "",
        "seDate": "2021-07-01~2021-07-06",
        "sortName": "",
        "sortType": "",
        "isHLtitle": "true",
        "searchkey": "江苏国泰",
    }
    z, meta = get(CN, p, True)
    sources.append(meta)
    for r in z["announcements"] or []:
        if r["secCode"] == "002091" and r["announcementId"] == "1210400033":
            a = {
                "date": "2021-07-03",
                "code": r["secCode"],
                "title": r["announcementTitle"],
                "id": r["announcementId"],
                "path": r["adjunctUrl"],
            }
            assert a["date"] in a["path"]
            more[a["id"]] = a
            extract(a)
    write("supplement", {"rows": list(more.values()), "sources": sources})


if __name__ == "__main__":
    additional()
