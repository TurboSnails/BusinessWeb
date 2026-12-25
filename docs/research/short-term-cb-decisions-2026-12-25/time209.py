"""Independent timestamp index for the frozen R5 events. No equity prices."""

import hashlib
import json
import re
import sys
from concurrent.futures import ThreadPoolExecutor

import pandas as pd

from events209 import HERE, load, read, write
from quotes209 import CACHE

sys.path.insert(0, str(HERE.parent / "short-term-gap-audit-2026-12-25"))
from notices183 import BASE, download


def batch(rows):
    stocks = sorted({r.stock for r in rows})
    lo = min(min(r.stamp[:10], r.day) for r in rows)
    hi = max(r.day for r in rows)
    url = (
        BASE
        + "?sr=-1&page_size=100&ann_type=A&stock_list="
        + ",".join(stocks)
        + "&begin_time="
        + lo
        + "&end_time="
        + hi
    )
    dest = CACHE / (hashlib.sha256(url.encode()).hexdigest() + ".em")
    if dest.exists():
        return json.loads(dest.read_bytes())
    out = []
    pages = []
    ids = set()
    for page in range(1, 51):
        data, sha = download(url + f"&page_index={page}")
        if page == 1:
            n = int(data["total_hits"])
        assert n == int(data["total_hits"]) and page == int(data["page_index"])
        pages.append(sha)
        for r in data["list"]:
            codes = sorted({v["stock_code"] for v in r["codes"]} & set(stocks))
            d = r["notice_date"][:10]
            assert codes and lo <= d <= hi
            ids.add(r["art_code"])
            if "不提前赎回" in r["title"]:
                out.append([codes, d, r["title"], r.get("eiTime"), r["art_code"]])
        if page * 100 >= n:
            break
    assert len(ids) == n, (url, n, len(ids))
    z = {"url": url, "n": n, "pages": pages, "docs": out}
    dest.write_text(json.dumps(z, ensure_ascii=False))
    print(lo, hi, n, len(out), flush=True)
    return z


def clean(title):
    s = re.split("[:：]", title, maxsplit=1)[-1]
    s = s[s.index("关于") :] if "关于" in s else s
    return re.sub(r"[^a-zA-Z0-9一-龥]", "", s)


def run():
    x = load()
    z = x[x.kind.eq("R") & x.status.eq("ok")]
    if "--fetch" in sys.argv:
        rows = list(z.itertuples())
        with ThreadPoolExecutor(3) as pool:
            pages = list(
                pool.map(batch, [rows[i : i + 12] for i in range(0, len(rows), 12)])
            )
        write(HERE / "index.json.gz", pages)
    docs = {v[-1]: v for page in read(HERE / "index.json.gz") for v in page["docs"]}
    out = []
    for r in z.itertuples():
        candidates = [
            d
            for d in docs.values()
            if r.stock in d[0]
            and d[1] in {r.stamp[:10], r.day, r.path.split("/")[1]}
            and clean(r.title) == clean(d[2])
        ]
        label = "ambiguous" if len(candidates) > 1 else "missing"
        item = {"id": r.id, "code": r.code, "entry": r.entry}
        if len(candidates) == 1:
            _, _, _, stamp, art = candidates[0]
            item.update(eiTime=stamp, art=art)
            if stamp:
                assert re.match(r"\d{4}-\d{2}-\d{2} \d\d:\d\d:\d\d", stamp)
                label = "early" if stamp[:19] < r.entry + " 09:15:00" else "late"
        out.append(dict(**item, timing=label))
    f = pd.DataFrame(out)
    f.to_csv(HERE / "timing.csv", index=False)
    print(f.timing.value_counts())


if __name__ == "__main__":
    run()
