"""Search by issuer when a broad search did not return a usable full text."""

import json
import re
from datetime import date, datetime, timedelta

from fetch356 import ROOT, cn, download, read, universe, write


def search(k, start=-1, end=9):
    e = universe()[k]
    stock = e["stock"]
    d = date.fromisoformat(e["start"])
    org = read(ROOT / "org.json.gz")[stock]
    data = {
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
        "stock": stock + "," + org,
        "seDate": str(d + timedelta(days=start)) + "~" + str(d + timedelta(days=end)),
        "searchkey": "",
    }
    out = []
    for i in range(1, 6):
        data["pageNum"] = i
        raw = json.loads(cn.f.load(cn.f.BASE, data).read_bytes())
        for v in raw["announcements"] or []:
            title = re.sub(r"</?em>|\s", "", v["announcementTitle"])
            if stock == v["secCode"] and "债" in title:
                out.append(
                    dict(
                        title=title,
                        path=v["adjunctUrl"],
                        code=stock,
                        date=str(
                            datetime.fromtimestamp(
                                v["announcementTime"] / 1000, cn.CN
                            ).date()
                        ),
                    )
                )
        if i * 30 >= raw["totalAnnouncement"]:
            break
    return out


def main():
    out = {}
    for k, expected in [
        ("123023", "1205903529"),
        ("128058", "1205875813"),
        ("128071", "1206527855"),
        ("128090", "1207197008"),
    ]:
        (v,) = [r for r in search(k, -12, 0) if expected in r["path"]]
        out[k] = v
        download(v)
    write(ROOT / "supplement.json.gz", out)


if __name__ == "__main__":
    main()
