"""Secondary notice index for timestamps. Never used to change ratings or entries."""

import hashlib
import json
import re
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import date

from pdf248 import CACHE, HERE, candidates, f

# isort: split
from bisect import bisect_right

from events209 import DS
from time209 import BASE, clean, download


def day(v):
    return max(v["stamp"][:10], v["path"].split("/")[1])


def batch(group):
    stocks = sorted({v["stock"] for v in group})
    start = min(min(v["stamp"][:10], v["path"].split("/")[1]) for v in group)
    end = max(map(day, group))
    base = (
        BASE
        + "?sr=-1&page_size=100&ann_type=A&stock_list="
        + ",".join(stocks)
        + "&begin_time="
        + start
        + "&end_time="
        + end
    )
    dest = CACHE / (hashlib.sha256(base.encode()).hexdigest() + ".em")
    if dest.exists():
        return json.loads(dest.read_bytes())
    docs = []
    pages = []
    for i in range(1, 51):
        z, h = download(base + "&page_index=" + str(i))
        pages.append(h)
        if i == 1:
            n = int(z["total_hits"])
        assert n == int(z["total_hits"]) and int(z["page_index"]) == i
        for item in z["list"]:
            codes = sorted({c["stock_code"] for c in item["codes"]} & set(stocks))
            assert codes and start <= item["notice_date"][:10] <= end
            if "评级" in item["title"] and "跟踪" in item["title"]:
                docs.append(
                    [
                        codes,
                        item["notice_date"][:10],
                        item["art_code"],
                        item["title"],
                        item.get("eiTime"),
                    ]
                )
        if i * 100 >= n:
            break
    assert i * 100 >= n
    res = {"url": base, "n": n, "pages": pages, "docs": docs}
    dest.write_text(json.dumps(res, ensure_ascii=False))
    return res


def main():
    dest = HERE / "timestamps.json.gz"
    rows = sorted(candidates(), key=lambda v: (day(v), v["id"]))
    if not dest.exists():
        groups = []
        for r in rows:
            if (
                not groups
                or len(groups[-1]) == 20
                or (
                    date.fromisoformat(day(r)) - date.fromisoformat(day(groups[-1][0]))
                ).days
                > 10
            ):
                groups.append([])
            groups[-1].append(r)
        print(len(groups), flush=True)
        with ThreadPoolExecutor(3) as pool:
            f.write(dest, list(pool.map(batch, groups)))
    index = defaultdict(dict)
    for part in f.read(dest):
        for codes, d, art, title, stamp in part["docs"]:
            for k in codes:
                index[k, d, clean(title)][art] = stamp
    result = {}
    for v in rows:
        entry = DS[bisect_right(DS, day(v))]
        choices = {}
        for d in {v["path"].split("/")[1], v["stamp"][:10]}:
            choices.update(index[v["stock"], d, clean(v["title"])])
        status = "missing" if not choices else "ambiguous"
        if len(choices) == 1:
            value = next(iter(choices.values()))
            if value and re.match(r"\d{4}-\d\d-\d\d \d\d:\d\d:", value):
                status = "early" if value[:19] < entry + " 09:15:00" else "late"
            else:
                status = "no_time"
        result[v["id"]] = {"entry": entry, "status": status, "match": choices}
    f.write(HERE / "times.json.gz", result)
    print(Counter(r["status"] for r in result.values()))


if __name__ == "__main__":
    main()
