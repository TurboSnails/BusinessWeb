"""Cross-check conversion dates in listing announcements for pre-period discounts."""

import re
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from pathlib import Path

import pandas as pd

from news212 import HERE, query, write
from verify212 import f, m, parse, read


def listings():
    terms = {r["SECURITY_CODE"]: r for r in read(m.SNAP)["cb_list"]}
    x = pd.read_csv(HERE / "events.csv", dtype={"code": str})
    z = x[x.rule == "preDiscount"]

    def narrow(lo, hi):
        try:
            return query(str(lo), str(hi), "可转换公司债券上市公告书")
        except AssertionError:
            if lo == hi:
                raise
            mid = lo + (hi - lo) // 2
            return narrow(lo, mid) + narrow(mid + timedelta(days=1), hi)

    spans = []
    for listed in sorted(
        date.fromisoformat(terms[k]["LISTING_DATE"][:10]) for k in z.code
    ):
        start = listed - timedelta(days=30)
        if spans and spans[-1][1] >= start and (listed - spans[-1][0]).days < 55:
            spans[-1] = (spans[-1][0], listed)
        else:
            spans.append((start, listed))
    batches = []
    for lo, hi in spans:
        batches += narrow(lo, hi)
    write(HERE / "listing_titles.json.gz", batches)
    docs = {
        v["path"]: v
        for g in batches
        for v in g["rows"]
        if re.fullmatch("finalpage/[0-9-]+/[0-9]+[.]PDF", v["path"], re.IGNORECASE)
    }
    tasks = {}
    out = {}
    with ThreadPoolExecutor(2) as pool:
        for row in z.itertuples():
            k = row.code
            bond = terms[k]
            listed = bond["LISTING_DATE"][:10]
            hits = [
                v
                for v in docs.values()
                if v["stock"] == bond["CONVERT_STOCK_CODE"]
                and 0
                <= (
                    date.fromisoformat(listed) - date.fromisoformat(v["stamp"][:10])
                ).days
                <= 30
                and "摘要" not in v["title"]
            ]
            out[k] = {
                "start": row.D,
                "signal": row.signal,
                "n": len(hits),
                "listed": listed,
            }
            if len(hits) == 1:
                if not (f.CACHE / Path(hits[0]["path"]).name.lower()).exists():
                    time.sleep(0.5)
                tasks[k] = pool.submit(parse, k, hits[0])
    for k, v in tasks.items():
        out[k].update(v.result())
    write(HERE / "listings.json.gz", out)


if __name__ == "__main__":
    listings()
