"""Supplement older two-section announcements with prior same-issue allocation notices."""

import datetime as dt
import json
import re
import time

from fetch197 import BASE, CACHE, HERE, load, read, retrieve, write


def find(row):
    lo = row["issue"]
    hi = row["date"]
    p = {
        "pageNum": 1,
        "pageSize": 30,
        "column": "szse",
        "tabName": "fulltext",
        "plate": "",
        "stock": "",
        "category": "",
        "trade": "",
        "seDate": lo + "~" + hi,
        "sortName": "",
        "sortType": "",
        "isHLtitle": "true",
        "searchkey": "优先配售结果",
    }
    z = json.loads(load(BASE, p).read_bytes())
    for a in z.get("announcements") or []:
        if a["secCode"] != row["stock"]:
            continue
        title = re.sub(r"</?em>|\s", "", a["announcementTitle"])
        date = (
            dt.datetime.fromtimestamp(
                a["announcementTime"] / 1000, dt.timezone(dt.timedelta(hours=8))
            )
            .date()
            .isoformat()
        )
        if lo < date <= hi and "优先配售结果" in title and "转" in title:
            return {
                "title": title,
                "date": date,
                "stock": row["stock"],
                "path": a["adjunctUrl"],
            }


def main():
    from pathlib import Path

    from fetch197 import universe
    from parse197 import clean

    out = {}
    for k, r in sorted(
        (
            read(HERE / "notices.json.gz")
            | read(HERE / "extra.json.gz")
            | read(HERE / "recovered.json.gz")
        ).items()
    ):
        s = clean(
            (CACHE / Path(r["path"]).name.lower()).with_suffix(".txt").read_text()
        )
        if (
            re.search("一、(?:本次可转债)?网上(?:认购结果|中签缴款)", s)
            and "网下" not in s
        ):
            time.sleep(0.5)
            hit = find(universe()[k] | r)
            if hit:
                out[k] = retrieve(k, hit)
            else:
                print("missing", k, flush=True)
    print(len(out))
    write(HERE / "priority.json.gz", out)


if __name__ == "__main__":
    main()
