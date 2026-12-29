"""Fill the historical gap between L-356 and L-354 before testing a trailing rule."""

import csv
import time
from concurrent.futures import ThreadPoolExecutor

from fetch383 import ARCHIVE, CACHE, ROOT, cn, download, write


def bridge():
    with (ARCHIVE / "short-term-cb-incidence-2026-12-28/extra.csv").open() as f:
        return {x["code"]: x for x in csv.DictReader(f)}


def main():
    import source314 as em
    from fallback314 import one

    p = {
        "reportName": "RPT_BOND_CB_LIST",
        "columns": "SECURITY_CODE,SECURITY_NAME_ABBR,LISTING_DATE,ISSUE_PRICE,ONLINE_GENERAL_AAU,ONLINE_GENERAL_LWR,PUBLIC_START_DATE,ISSUE_TYPE",
        "filter": "(PUBLIC_START_DATE>='2022-06-01')(PUBLIC_START_DATE<='2022-07-31')",
        "sortColumns": "SECURITY_CODE",
        "sortTypes": "1",
        "pageNumber": 1,
        "pageSize": 500,
    }
    raw, digest = em.grab(em.URL, CACHE / "summer", p)
    items = {
        v["SECURITY_CODE"]: v
        for v in raw["result"]["data"]
        if not v["SECURITY_CODE"].startswith("404")
    }
    assert len(items) == 26 and items.keys() == bridge().keys()
    write(ROOT / "summer.json.gz", {"params": p, "digest": digest, "items": items})
    q = cn.query("2022-06-01", "2022-08-12", "中签率")
    write(ROOT / "summerSearch.json.gz", q)

    def get(k):
        s = bridge()[k]
        time.sleep(0.45)
        download(s | {"path": s["offer"]})
        for part in q:
            for r in part["rows"]:
                if r["stock"] == s["stock"]:
                    download(r)
        return k, one(CACHE, k, items[k]["LISTING_DATE"][:10])

    with ThreadPoolExecutor(3) as pool:
        write(ROOT / "summerBars.json.gz", dict(pool.map(get, items)))


if __name__ == "__main__":
    main()
