"""Archive CNINFO indexes and verify official notice identities against the CB panel."""

import csv
import re
import sys
import time
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from hashlib import sha256
from pathlib import Path

HERE = Path(__file__).resolve().parent
CACHE = Path("/tmp/L261")
CACHE.mkdir(exist_ok=True)
sys.path.insert(0, str(HERE.parent / "short-term-cb-decisions-2026-12-25"))
from events209 import DS, IX, m, market, read
from fetch209 import f, query

__all__ = [
    "CACHE",
    "DS",
    "HERE",
    "IX",
    "f",
    "load",
    "m",
    "market",
    "notices",
    "query",
    "read",
    "roster",
    "save",
]
f.CACHE = CACHE
TERMS = [
    "转 到期兑付",
    "转 到期赎回",
    "转 即将到期",
    "岭南转债 到期",
    "转债 停止交易",
    "健友转债 股份变动",
    "转债 兑付 风险",
    "健友转债",
    "大族转债",
]
INTERVALS = (
    [("2017-12-01", "2026-11-27")] * 2
    + [("2022-10-01", "2026-11-27")] * 2
    + [
        ("2022-11-01", "2024-12-31"),
        ("2026-04-17", "2026-05-30"),
        ("2022-11-01", "2026-11-27"),
        ("2026-04-17", "2026-08-31"),
        ("2024-02-01", "2024-05-01"),
    ]
)


def save(name, rows):
    with (HERE / name).open("w", newline="") as file:
        w = csv.DictWriter(file, list(rows[0]), lineterminator="\n")
        w.writeheader()
        w.writerows(rows)


def load(name):
    with (HERE / name).open() as file:
        return list(csv.DictReader(file))


def roster():
    out = {}
    for x in read(m.SNAP)["cb_list"]:
        k = x["SECURITY_CODE"]
        if not x["LISTING_DATE"] or k.startswith("404"):
            continue
        if (
            x["BOND_EXPIRE"] not in ["5", "6"]
            or not "2023" <= str(x["EXPIRE_DATE"])[:10] <= "2026-10-31"
        ):
            continue
        out[k] = {
            "code": k,
            "name": x["SECURITY_NAME_ABBR"],
            "stock": x["CONVERT_STOCK_CODE"],
            "expiry": x["EXPIRE_DATE"][:10],
        }
    return out


def notices(index):
    out = {}
    for r in roster().values():
        for row in index:
            day = max(row["stamp"][:10], row["path"].split("/")[1])
            if (
                row["stock"] != r["stock"]
                or abs((date.fromisoformat(day) - date.fromisoformat(r["expiry"])).days)
                >= 80
            ):
                continue
            if not re.search("转债|可转换|转[0-9]", row["title"]) or not re.fullmatch(
                "finalpage/[0-9-]+/[0-9]+[.]pdf", row["path"], re.IGNORECASE
            ):
                continue
            out[row["id"]] = dict(
                **r, **{x: row[x] for x in ("id", "title", "stamp", "path")}, day=day
            )
    return sorted(out.values(), key=lambda x: (x["code"], x["day"], x["id"]))


def pdf(r):
    txt = CACHE / (r["id"] + ".txt")
    if not txt.exists():
        time.sleep(0.42)
    try:
        p = f.load(f.PDF + r["path"])
    except ValueError:
        return dict(**r, sha256="")
    return dict(**r, sha256=sha256(p.read_bytes()).hexdigest())


def main():
    index = []
    for i, key in enumerate(TERMS):
        path = HERE / f"index{i}.json.gz"
        if not path.exists():
            temp = CACHE / path.name
            f.write(path, read(temp) if temp.exists() else query(*INTERVALS[i], key))
        for c in read(path):
            assert c["key"] == key and c["n"] == len(c["rows"])
            index.extend(c["rows"])
    rows = notices(index)
    print(len(rows), len({x["code"] for x in rows}), flush=True)
    with ThreadPoolExecutor(5) as pool:
        verified = list(pool.map(pdf, rows))
    save("notices.csv", verified)
    import pymupdf

    for r in verified:
        if not r["sha256"]:
            continue
        p = CACHE / (r["id"] + ".pdf")
        txt = CACHE / (r["id"] + ".txt")
        with pymupdf.open(p) as doc:
            t = "".join(page.get_text() for page in doc)
            txt.write_text(re.sub(r"\s+", "", unicodedata.normalize("NFKC", t)))
    print("failed", sum(not x["sha256"] for x in verified))


if __name__ == "__main__":
    main()
