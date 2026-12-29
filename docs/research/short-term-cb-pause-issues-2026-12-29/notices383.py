"""Search by issuer when a broad search did not return a usable full text."""

import json
import re
from datetime import date, datetime, timedelta

from fetch383 import ROOT, cn, read, universe, write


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
            if stock == v["secCode"] and "发行" in title:
                out.append(
                    {
                        "title": title,
                        "path": v["adjunctUrl"],
                        "code": stock,
                        "date": str(
                            datetime.fromtimestamp(
                                v["announcementTime"] / 1000, cn.CN
                            ).date()
                        ),
                    }
                )
        if i * 30 >= raw["totalAnnouncement"]:
            break
    return out


if __name__ == "__main__":
    out = {}
    for k in ["128016", "128019", "128020"]:
        (v,) = [r for r in search(k, -12, 10) if "发行公告（更新后）" in r["title"]]
        out[k] = v
    write(ROOT / "updated.json.gz", out)
