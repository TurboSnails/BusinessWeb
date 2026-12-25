"""Reconcile contract dates, weekend roll, code references and disclosure dates."""

import re
import unicodedata
from bisect import bisect_left
from collections import Counter
from pathlib import Path

import pandas as pd

from events212 import DS, HERE, read, write
from verify212 import extract, f

EXTRA = {
    "113506": ["2018-10-16/1205506002", "2018-10-17/1205507968"],
    "127064": ["2022-11-23/1215174854"],
}


def expand(text):
    t = re.sub(r"\s", "", unicodedata.normalize("NFKC", text))
    t = re.sub(
        r"转股(?:的)?(?:起止日期|期)[^。]{0,65}满(?:6|六)个月后的第(?:一|1)个交易日(?:起至可转债到期日止[。,(]即自?|[(])(?=20)",
        "转股起止日期",
        t,
    )
    return extract(
        t.replace("转股的起", "转股起")
        .replace("转股期起止", "转股起止")
        .replace("转股期起始", "转股起始")
    )


def refine():
    data = read(HERE / "verified.json.gz")
    for k, docs in EXTRA.items():
        fixes = [f.retrieve(k, {"path": "finalpage/" + doc + ".PDF"}) for doc in docs]
        data[k].update(fixes[-1], additional=fixes[:-1], stamp=docs[-1][:10])
    lists = read(HERE / "listings.json.gz")
    for k, doc in {
        "113621": "2021-02-18/1209269958",
        "127029": "2021-04-22/1209756231",
        "113048": "2021-05-27/1210104072",
    }.items():
        lists[k].update(
            f.retrieve(k, {"path": "finalpage/" + doc + ".PDF"}),
            stamp=doc[:10],
            alternative_query="债券上市公告",
        )
    for label, src in [("conversion", data), ("listing", lists)]:
        for k, r in src.items():
            if "hash" not in r:
                continue
            text = (
                (f.CACHE / Path(r["path"]).name.lower()).with_suffix(".txt").read_text()
            )
            dates, codes = expand(text)
            r.update(dates=dates, code_in_text=k in codes)
        write(HERE / (label + "_audit.json.gz"), src)


def classify(day, dates):
    if day in dates:
        return "exact"
    if any(DS[0] < d <= DS[-1] and DS[bisect_left(DS, d)] == day for d in dates):
        return "next"
    return "other" if dates else "no_date"


def main():
    out = []
    for label in ["conversion", "listing"]:
        docs = read(HERE / (label + "_audit.json.gz"))
        for k, r in sorted(docs.items()):
            valid = "hash" in r
            flag = classify(r["start"], r["dates"]) if valid else "missing"
            out.append(
                {
                    "source": label,
                    "code": k,
                    "D": r["start"],
                    "days": r.get("days"),
                    "flag": flag,
                    "code_in_text": r.get("code_in_text", False),
                    "dates": " ".join(r.get("dates", [])),
                    "date": r.get("stamp", "")[:10],
                    "url": f.PDF + r["path"] if valid else "",
                    "early": valid
                    and max(r["stamp"][:10], r["path"].split("/")[1])
                    < DS[DS.index(r["start"]) - 6],
                }
            )
        print(
            label,
            Counter(
                (v["flag"], v["code_in_text"]) for v in out if v["source"] == label
            ),
        )
    pd.DataFrame(out).to_csv(HERE / "dates.csv", index=False)


if __name__ == "__main__":
    import sys

    if "--parse" in sys.argv:
        refine()
    main()
