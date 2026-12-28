"""Cache issue lottery result PDFs separately from the pre-existing allocation rates."""

import re
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path

HERE = Path(__file__).resolve().parent
SALE = HERE.parent / "short-term-cb-sale-2026-12-27"
sys.path.insert(0, str(HERE.parent / "short-term-cb-decisions-2026-12-25"))
import fetch209 as f
from quotes209 import m, read, write

CACHE = Path("/tmp/bw354")


def getpdf(row):
    try:
        f.f.load(f.f.PDF + row["path"])
    except ValueError:
        print("unavailable", row["path"], flush=True)


def main(word="中签结果"):
    CACHE.mkdir(exist_ok=True)
    f.f.CACHE = CACHE
    issues = read(SALE / "checks.json.gz")["issues"]
    codes = {
        v["SECURITY_CODE"]: v["CONVERT_STOCK_CODE"]
        for v in read(m.SNAP)["cb_list"]
        if v["SECURITY_CODE"] in issues
    }
    records = []
    with ThreadPoolExecutor(3) as pool:
        for year in range(2022, 2027):
            start = max("2022-06-25", f"{year}-01-01")
            end = min("2026-12-25", f"{year}-12-31")
            for part in f.query(start, end, word):
                for r in part["rows"]:
                    title = r["title"]
                    if (
                        "债" not in title
                        or not re.search("中签(号|结果)", title)
                        or "中签率" in title
                    ):
                        continue
                    cand = [
                        k
                        for k, v in issues.items()
                        if codes[k] == r["stock"]
                        and 0
                        <= (
                            date.fromisoformat(r["stamp"][:10])
                            - date.fromisoformat(v["sub"])
                        ).days
                        <= 12
                    ]
                    r["codes"] = cand
                    records.append(r)
                    if cand:
                        pool.submit(getpdf, r)
            write(CACHE / (word + ".gz"), records)
            print(
                year, len(records), sum(bool(r["codes"]) for r in records), flush=True
            )
    write(
        HERE / ("titles.json.gz" if word == "中签结果" else "numbers.json.gz"), records
    )


if __name__ == "__main__":
    main(sys.argv[1])
