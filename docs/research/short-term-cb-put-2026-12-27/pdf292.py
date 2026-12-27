"""Fetch the earliest put notice of each issuer episode and any corrections."""

import csv
import hashlib
import re
import time
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from datetime import date

from fetch292 import CACHE, HERE, f


def save(name, rows):
    with (HERE / name).open("w") as file:
        w = csv.DictWriter(file, fieldnames=rows[0], lineterminator="\n")
        w.writeheader()
        w.writerows(rows)


def load(name):
    with (HERE / name).open() as file:
        return list(csv.DictReader(file))


def eligible(r):
    t = r["title"]
    return (
        "回售" in t
        and re.search("转债|可转换|转[0-9]|转[一二三四五六]", t)
        and not (
            re.search("暂停转股|停止转股|恢复转股", t) and not re.search("暨|并|及", t)
        )
        and not re.search(
            "中诚信|中证鹏元|注销情况|评级|事宜的相关|回售相关事项|核查|见证|法律|意见|结果|完成|回售情况|风险提示|可能|预计|进展|不触发|尚未|兑付|募集说明书|回售资金|付息公告|不行使|不实施|到期赎回|关于回复",
            t,
        )
        and re.match("^[036][0-9]{5}$", r["stock"])
        and r["path"].lower().endswith(".pdf")
    )


def roster(rows):
    # Earmarked notices discuss future implementation but give no schedule.
    rows = [
        r for r in rows if r["id"] not in {"1206932548", "1222244591", "1224040793"}
    ]
    unique = {
        r["id"]: dict(**r, day=max(r["stamp"][:10], r["path"].split("/")[1]))
        for r in rows
        if eligible(r)
    }
    from parse292 import BONDS

    lookup = {}
    for v in BONDS.values():
        lookup.setdefault(v["CONVERT_STOCK_CODE"], []).append(v)
    first = {}
    picked = []
    for r in sorted(
        unique.values(), key=lambda r: (r["day"], "提示" in r["title"], r["id"])
    ):
        key = (
            r["stock"],
            next(
                (
                    v["SECURITY_CODE"]
                    for v in lookup.get(r["stock"], [])
                    if v["SECURITY_NAME_ABBR"] in r["title"]
                ),
                "",
            ),
        )
        day = date.fromisoformat(r["day"])
        if (
            key not in first
            or (day - first[key]).days > 35
            or re.search("更正|调整|延期|补充|修正", r["title"])
        ):
            picked.append(r)
            first[key] = day
    return picked


def fetch(r):
    if not (CACHE / (r["id"] + ".pdf")).exists():
        time.sleep(0.6)
    try:
        p = f.load(f.PDF + r["path"])
    except ValueError:
        return ""
    return hashlib.sha256(p.read_bytes()).hexdigest()


def process(rows):
    import pymupdf

    print(len(rows), flush=True)
    with ThreadPoolExecutor(4) as pool:
        for r, h in zip(rows, pool.map(fetch, rows), strict=True):
            r["sha256"] = h
            if h:
                txt = CACHE / (r["id"] + ".txt")
                if not txt.exists():
                    with pymupdf.open(CACHE / (r["id"] + ".pdf")) as doc:
                        t = "".join(page.get_text() for page in doc)
                        txt.write_text(
                            re.sub(r"\s+", "", unicodedata.normalize("NFKC", t))
                        )
    print("missing", sum(not r["sha256"] for r in rows))


if __name__ == "__main__":
    rows = roster(
        r
        for i in range(3)
        for part in f.read(HERE / f"index{i}.json.gz")
        for r in part["rows"]
    )
    process(rows)
    save("notices.csv", rows)
