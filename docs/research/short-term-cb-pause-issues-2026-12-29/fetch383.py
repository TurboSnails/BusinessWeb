"""Fetch the earlier subscription register and original CNINFO issue/rate disclosures."""

import re
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent
ARCHIVE = ROOT.parent
CACHE = Path("/tmp/bw383")
CACHE.mkdir(exist_ok=True)
ALLOT = ARCHIVE / "short-term-allot-2026-12-25"
sys.path.insert(0, str(ARCHIVE / "short-term-cb-sale-2026-12-27"))
sys.path.insert(0, str(ARCHIVE / "short-term-cb-decisions-2026-12-25"))
import fetch209 as cn
from fetch197 import read, write

cn.f.CACHE = CACHE


def universe():
    return {
        r["SECURITY_CODE"]: {
            "stock": r["CONVERT_STOCK_CODE"],
            "start": r["PUBLIC_START_DATE"][:10],
            "day": r["LISTING_DATE"][:10],
        }
        for r in read(ALLOT / "issues.json.gz")["rows"]
        if "2017-09-08" <= (r["PUBLIC_START_DATE"] or "") < "2019-01-01"
        and not r["SECURITY_CODE"].startswith("404")
    }


def east():
    import source314 as em

    p = {
        "reportName": "RPT_BOND_CB_LIST",
        "columns": "SECURITY_CODE,SECURITY_NAME_ABBR,LISTING_DATE,ISSUE_PRICE,ONLINE_GENERAL_AAU,ONLINE_GENERAL_LWR,PUBLIC_START_DATE,ISSUE_TYPE",
        "filter": "(PUBLIC_START_DATE>='2017-09-08')(PUBLIC_START_DATE<='2018-12-31')",
        "sortColumns": "SECURITY_CODE",
        "sortTypes": "1",
        "pageNumber": 1,
        "pageSize": 500,
    }
    raw, digest = em.grab(em.URL, CACHE / "register", p)
    z = raw["result"]
    assert z["count"] == len(z["data"])
    items = {
        v["SECURITY_CODE"]: v
        for v in z["data"]
        if not v["SECURITY_CODE"].startswith("404")
    }
    print(len(items), set(items) ^ set(universe()), flush=True)
    write(ROOT / "register.json.gz", {"params": p, "digest": digest, "items": items})


def rates():
    parts = []
    for y in range(2017, 2020):
        parts.extend(cn.query(f"{y}-01-01", min("2019-01-12", f"{y}-12-31"), "中签率"))
    write(ROOT / "search.json.gz", parts)


def matched(kind):
    if kind == "offer":
        candidates = read(ALLOT / "titles.json.gz")["rows"]
    else:
        candidates = [
            {
                "code": r["stock"],
                "date": r["stamp"][:10],
                "path": r["path"],
                "title": r["title"],
            }
            for part in read(ROOT / "search.json.gz")
            for r in part["rows"]
        ]
    out = {}
    for k, r in universe().items():
        day = date.fromisoformat(r["start"])
        lower, upper = (
            (day - timedelta(days=12), day - timedelta(days=1))
            if kind == "offer"
            else (day, day + timedelta(days=12))
        )
        hits = [
            v
            for v in candidates
            if v["code"] == r["stock"]
            and str(lower) <= v["date"] <= str(upper)
            and (
                kind != "offer" or re.search("(?:债券|可转债)之?发行公告$", v["title"])
            )
        ]
        if len(hits) != 1:
            print(
                kind,
                k,
                r["stock"],
                r["start"],
                len(hits),
                [v["title"] for v in hits],
                flush=True,
            )
        out[k] = hits
    return out


def download(item):
    path = item["path"]
    for old in [Path("/tmp/allot189"), Path("/tmp/cb197")]:
        f = old / path.split("/")[-1].lower()
        if f.exists() and f.read_bytes().startswith(b"%PDF"):
            return f
    return cn.f.load(cn.f.PDF + path)


def prefetch(kind):
    rows = [v for group in matched(kind).values() for v in group]

    def run(row):
        time.sleep(0.68)
        try:
            download(row)
        except (ValueError, OSError) as e:
            print(str(e)[:110], flush=True)

    with ThreadPoolExecutor(3) as pool:
        for i, _ in enumerate(pool.map(run, rows)):
            if i % 80 == 0:
                print("downloaded", kind, i, len(rows), flush=True)


if __name__ == "__main__":
    for arg in sys.argv[1:]:
        if arg == "east":
            east()
        elif arg == "search":
            rates()
        else:
            prefetch(arg)
