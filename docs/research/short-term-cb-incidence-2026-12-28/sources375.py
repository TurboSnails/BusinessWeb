"""Collect the June/July 2022 offers missing between L-356 and L-354."""

import csv
import gzip
import json
import re
import sys
from datetime import date, timedelta
from decimal import Decimal as D
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
OLD = ROOT / "short-term-allot-2026-12-25"
LOC = ROOT / "short-term-cb-entitlement-2026-12-28"
INV = ROOT / "short-term-merger-exit-2026-12-28/initial.csv.gz"
BARS = ROOT / "short-term-newcb-2026-12-25/quotes.json.gz"
sys.path.insert(0, str(LOC))
import terms374


def read(p):
    with gzip.open(p) as f:
        return json.load(f)


def master():
    raw = read(OLD / "issues.json.gz")["rows"]
    return {
        e["SECURITY_CODE"]: e
        for e in raw
        if "2019" <= e["PUBLIC_START_DATE"] < "2023"
        and not e["SECURITY_CODE"].startswith("404")
    }


def fetch():
    cache = Path("/tmp/bw375")
    cache.mkdir(exist_ok=True)
    sys.path.insert(0, str(OLD))
    import fetch189 as em

    em.CACHE = cache
    titles = []
    for j in range(1, 27):
        params = {
            "pageNum": j,
            "pageSize": 30,
            "column": "szse",
            "tabName": "fulltext",
            "plate": "",
            "stock": "",
            "category": "",
            "trade": "",
            "seDate": "2022-05-20~2022-07-31",
            "sortName": "",
            "sortType": "",
            "isHLtitle": "true",
            "searchkey": "可转换公司债券发行公告",
        }
        data, _ = em.get(em.CN, params, True)
        for v in data["announcements"] or []:
            titles.append(
                {
                    "code": v["secCode"],
                    "date": v["adjunctUrl"].split("/")[1],
                    "path": v["adjunctUrl"],
                    "title": re.sub(r"</?em>|\s", "", v["announcementTitle"]),
                }
            )
        print(j, len(titles), data["totalAnnouncement"], flush=True)
        if len(titles) >= data["totalAnnouncement"]:
            break
    # Search totals vary by page. Reconcile all codes against the fixed register instead.
    titles = list(
        {v["path"]: v for v in titles + read(OLD / "titles.json.gz")["rows"]}.values()
    )
    out = []
    for k, r in sorted(master().items()):
        sub = r["PUBLIC_START_DATE"][:10]
        if not "2022-06" <= sub < "2022-08":
            continue
        record = r["SECURITY_START_DATE"][:10]
        stock = r["CONVERT_STOCK_CODE"]
        start = str(date.fromisoformat(record) - timedelta(days=10))
        candidates = [
            v
            for v in titles
            if v["code"] == stock
            and start <= v["date"] <= record
            and re.search(r"(?:债券|可转债)之?发行公告$", v["title"])
        ]
        if not candidates:
            ds = json.loads((BARS.parent / "calendar.json").read_text())
            pub = ds[ds.index(sub) - 2]
            query = params | {"seDate": pub + "~" + pub, "pageNum": 1}
            page, _ = em.get(em.CN, query, True)
            candidates = [
                {"path": v["adjunctUrl"]}
                for v in page["announcements"]
                if v["secCode"] == stock
                and re.search(
                    r"(?:债券|可转债)之?发行公告$",
                    re.sub(r"</?em>|\s", "", v["announcementTitle"]),
                )
            ]
        assert len(candidates) == 1, (k, candidates)
        v = candidates[0]
        s, h = terms374.document(v["path"], Path("/tmp/bw375/extra"))
        if k == "123152":
            # Two main clauses and the register give the yuan amount. One parenthesis labels the bond count as yuan.
            assert s.count("每股配售2.3041元") == 2 and "每股配售0.023041元" in s
            price, mode = D("2.3041"), "yuan"
        else:
            price, mode = terms374.quoted(k, s)
        assert (
            price == D(str(r["FIRST_PER_PREPLACING"]))
            and stock in s
            and "优先配售" in s
            and "足额" in s
        ), k
        for day in (record, sub):
            y, m, d = map(int, day.split("-"))
            assert re.search(f"{y}年0?{m}月0?{d}日", s), k
        print(k, mode, price, flush=True)
        out.append([k, stock, record, sub, str(price), v["path"], h])
    assert len(out) == 26
    with (HERE / "extra.csv").open("w") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(["code", "stock", "record", "sub", "perShare", "offer", "sha256"])
        w.writerows(out)


if __name__ == "__main__":
    fetch()
