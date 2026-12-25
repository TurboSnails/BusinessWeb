"""Check stated conversion-start dates in issuer PDFs without using outcomes."""

import re
import time
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path

from news212 import HERE, write

# isort: split
from fetch209 import f
from quotes209 import m, read


def extract(text):
    t = re.sub(r"\s", "", unicodedata.normalize("NFKC", text))
    found = set()
    # A date after a conversion-period label can also be its end. Only
    # consider the first date after the label, not subsequent mentions.
    for hit in re.finditer(
        r"转股(?:起[止始]?(?:日期|时间|日)?|期限|期|时间|开始(?:日期|时间|日)?|日期|期间)[^0-9]{0,22}(20\d{2})[年./-](\d{1,2})[月./-](\d{1,2})日?",
        t,
    ):
        try:
            found.add(str(date(*map(int, hit.groups()))))
        except ValueError:
            pass
    return sorted(found), set(re.findall(r"(?<!\d)1[12]\d{4}(?!\d)", t))


def parse(k, r):
    data = f.retrieve(k, r)
    if "hash" not in data:
        return data
    text = (f.CACHE / Path(r["path"]).name.lower()).with_suffix(".txt").read_text()
    dates, codes = extract(text)
    return data | {"dates": dates, "code_in_text": k in codes}


def sample():
    docs = [
        doc
        for z in read(HERE / "titles.json.gz")
        for doc in z["rows"]
        if re.fullmatch("finalpage/[0-9-]+/[0-9]+[.]PDF", doc["path"], re.IGNORECASE)
    ]
    terms = read(HERE / "terms.json")["rows"]
    cases = {}
    for bond in read(m.SNAP)["cb_list"]:
        k = bond["SECURITY_CODE"]
        if k.startswith("404") or not bond["LISTING_DATE"]:
            continue
        issue, day = terms.get(k, ("", ""))
        if not ("2018-02" <= day < "2026-11"):
            continue
        rows = [
            r
            for r in docs
            if r["stock"] == bond["CONVERT_STOCK_CODE"]
            and abs(
                (date.fromisoformat(day) - date.fromisoformat(r["stamp"][:10])).days
            )
            <= 35
        ]
        cases[k] = {
            "start": day,
            "days": (date.fromisoformat(day) - date.fromisoformat(issue)).days,
            "n": len(rows),
        }
        if len(rows) == 1:
            cases[k]["doc"] = rows[0]
    return cases


def main():
    cases = sample()
    print("unique", sum("doc" in r for r in cases.values()), flush=True)
    tasks = {}
    f.CACHE.mkdir(exist_ok=True)
    with ThreadPoolExecutor(max_workers=4) as pool:
        for k, r in sorted(cases.items()):
            doc = r.pop("doc", None)
            if not doc:
                continue
            if not (f.CACHE / Path(doc["path"]).name.lower()).exists():
                time.sleep(0.3)
            tasks[k] = pool.submit(parse, k, doc)
            if len(tasks) % 100 == 0:
                print(len(tasks), flush=True)
    for k, r in cases.items():
        if k in tasks:
            r.update(tasks[k].result())
    write(HERE / "verified.json.gz", cases)


if __name__ == "__main__":
    main()
