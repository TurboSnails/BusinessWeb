"""Issuer-specific searches for titles missing from broad keyword queries."""

import json
import re
import sys
from datetime import date, timedelta

from fetch354 import CACHE, HERE, SALE, f, read, write


def issuer(k, stock, sub):
    from datetime import datetime

    d = date.fromisoformat(sub)
    p = {
        "pageNum": 1,
        "pageSize": 30,
        "column": "szse",
        "tabName": "fulltext",
        "plate": "",
        "category": "",
        "trade": "",
        "sortName": "",
        "sortType": "",
        "isHLtitle": "true",
        "stock": "",
        "seDate": str(d) + "~" + str(d + timedelta(days=6)),
        "searchkey": "中签号码" if k.startswith("12") else "中签结果",
    }
    a = json.loads(f.f.load(f.f.BASE, p).read_bytes())
    ids = {r["orgId"] for r in a["announcements"] or [] if r["secCode"] == stock}
    if not ids:
        p["searchkey"] = "中签率"
        a = json.loads(f.f.load(f.f.BASE, p).read_bytes())
        ids = {r["orgId"] for r in a["announcements"] or [] if r["secCode"] == stock}
    assert len(ids) == 1, (k, stock)
    p.update(
        stock=stock + "," + ids.pop(),
        searchkey="",
        seDate=str(d - timedelta(days=12)) + "~" + str(d),
    )
    a = json.loads(f.f.load(f.f.BASE, p).read_bytes())
    for r in a["announcements"] or []:
        title = re.sub(r"</?em>|\s", "", r["announcementTitle"])
        if r["secCode"] == stock and re.search("债.*发行公告$", title):
            return {
                "path": r["adjunctUrl"],
                "code": stock,
                "id": r["announcementId"],
                "title": title,
                "date": str(
                    datetime.fromtimestamp(r["announcementTime"] / 1000, f.CN).date()
                ),
            }
    print(
        "missing",
        k,
        a["totalAnnouncement"],
        [
            r["announcementTitle"]
            for r in a["announcements"] or []
            if "债" in r["announcementTitle"]
        ][:4],
        flush=True,
    )


def main():
    f.f.CACHE = CACHE
    issues = read(SALE / "checks.json.gz")["issues"]
    by = {
        v["codes"][0]: v["stock"]
        for name in ["titles", "numbers"]
        for v in read(HERE / f"{name}.json.gz")
        if v["codes"]
    }
    offers = {} if len(sys.argv) > 1 else read(HERE / "offers.json.gz")
    for k in sys.argv[1:] or sorted(
        {k for k, v in issues.items() if v["sub"] >= "2022-08-01"} - set(offers)
    ):
        r = issuer(k, by[k], issues[k]["sub"])
        if r:
            f.f.load(f.f.PDF + r["path"])
            offers[k] = r
            print(k, r["path"], flush=True)
    write(CACHE / "supp.gz" if len(sys.argv) > 1 else HERE / "offers.json.gz", offers)


if __name__ == "__main__":
    main()
