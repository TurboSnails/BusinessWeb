"""Post hoc public titles around two known trades, excluded from signal selection."""

import hashlib
import json
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path

import requests

HERE = Path(__file__).resolve().parent


def collect(code, org, start, end):
    p = {
        "pageNum": 1,
        "pageSize": 30,
        "column": "szse",
        "tabName": "fulltext",
        "stock": code + "," + org,
        "seDate": start + "~" + end,
        "searchkey": "",
        "isHLtitle": "true",
        "plate": "",
        "category": "",
        "trade": "",
        "sortName": "",
        "sortType": "",
    }
    r = requests.post(
        "https://www.cninfo.com.cn/new/hisAnnouncement/query",
        data=p,
        headers={"User-Agent": "Mozilla/5.0"},
        timeout=25,
    )
    r.raise_for_status()
    v = r.json()
    assert (
        0 < v["totalAnnouncement"] <= 30
        and len(v["announcements"]) == v["totalAnnouncement"]
    )
    rows = []
    for a in v["announcements"]:
        assert a["secCode"] == code
        stamp = datetime.fromtimestamp(
            a["announcementTime"] / 1000, timezone(timedelta(hours=8))
        ).isoformat()
        assert start <= stamp[:10] <= end
        rows.append(
            [
                stamp,
                a["announcementId"],
                re.sub(r"\s", "", a["announcementTitle"]),
                a["adjunctUrl"],
            ]
        )
    return {
        "params": p,
        "sha256": hashlib.sha256(r.content).hexdigest(),
        "titles": rows,
    }


if __name__ == "__main__":
    z = [
        collect(*args)
        for args in [
            ("300343", "9900022339", "2021-07-02", "2021-07-19"),
            ("300102", "9900012935", "2020-02-11", "2020-03-02"),
        ]
    ]
    (HERE / "context.json").write_text(
        json.dumps(z, ensure_ascii=False, indent=2) + "\n"
    )
    for item in z:
        for row in item["titles"]:
            print(row[0][:10], row[1], row[2][:50])
