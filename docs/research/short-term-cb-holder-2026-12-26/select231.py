"""Align disclosure dates, identify the bond and match without opening the trade window."""

import hashlib
import re
import sys
import time
from bisect import bisect_right
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from statistics import mean

import pandas as pd

from source231 import CACHE, HERE, f

# isort: split
from events209 import DS, IX, e, m, market

RULES = ["S1", "S5", "W1", "W5"]
DROP = r"持股计划|减持计划|计划减持|减持.{0,6}股份(?!有限)|股份减持|承销商|更正|修订|补充|核查|意见"


def keep(title):
    return bool(
        "公告" in title
        and "减持" in title
        and re.search("股东|实际控制人|一致行动人", title)
        and re.search("转债|可转换.{0,4}债券", title)
        and not re.search(DROP, title)
    )


def bucket(listed, i):
    # Older issues predate the calendar. They already exceed 125 days, and
    # reverse listing-date rank is exactly trading age rank including ties.
    age = i - IX.get(listed, -1)
    return 0 if age <= 20 else (1 if age <= 125 else 2)


def pair(k, pool):
    x = pool[k]
    same = [u for u, r in pool.items() if u != k and r["bucket"] == x["bucket"]]
    a = sorted(same, key=lambda c: (abs(x["parity"] - pool[c]["parity"]), c))[:5]
    keys = ["price", "parity", "size", "age"]
    if x["prior"] is not None:
        keys.append("prior")
    bpool = {
        u: [r[g] for g in keys]
        for u, r in pool.items()
        if u[:2] == k[:2] and ("prior" not in keys or r["prior"] is not None)
    }
    if len(a) < 5 or len(bpool) < 6:
        return None
    ranks = pd.DataFrame.from_dict(bpool, orient="index").rank(method="average")
    dist = ((ranks - ranks.loc[k]) ** 2).sum(axis=1).to_dict()
    b = sorted((u for u in bpool if u != k), key=lambda u: (dist[u], u))[:5]
    return a, b


def candidates(chunks, info, q, clean):
    companies = defaultdict(list)
    for k, r in info.items():
        companies[r["stock"]].append(k)
    docs = {}
    for page in chunks:
        for r in page["rows"]:
            assert docs.setdefault(r["id"], r) == r
    out = []
    for r in docs.values():
        title = r["title"]
        day = max(r["stamp"][:10], r["path"].split("/")[1])
        i = bisect_right(DS, day)
        item = dict(r, day=day, entry=DS[i], prev=DS[i - 1], status="title")
        out.append(item)
        if not keep(title) or (
            clean and re.search("减持及公司可转债转股|因可转债转股减持|不减持", title)
        ):
            continue
        keys = companies[r["stock"]]
        named = [k for k in keys if info[k]["name"] and info[k]["name"] in title]
        quoted = [
            k
            for k in keys
            if info[k]["listed"] <= DS[i - 1] and DS[i - 1] in q.get(k, {})
        ]
        options = named or quoted
        if len(options) != 1:
            item["status"] = "ambiguous" if options else "no_code"
            continue
        k = options[0]
        item.update(
            code=k,
            name=info[k]["name"],
            method="title" if named else "unique",
            status="pending" if info[k]["listed"] <= DS[i - 1] else "prelisting",
        )
    return sorted(out, key=lambda x: (x["entry"], x["stamp"], x["id"]))


def select(chunks, info, q, em, clean=True):
    log = candidates(chunks, info, q, clean)
    events = defaultdict(set)
    last = {}
    for r in log:
        if r["status"] != "pending":
            continue
        k = r["code"]
        i = IX[r["entry"]]
        events[i].add(k)
        if i - last.get(k, -100) <= 10:
            r["status"] = "repeat"
        else:
            last[k] = i
    prev_i = None
    for r in log:
        if r["status"] != "pending":
            continue
        k = r["code"]
        i = IX[r["entry"]]
        d = DS[i - 1]
        if i != prev_i:
            features = {}
            for u, x in info.items():
                if not e.tradable(info, q, em, u, d):
                    continue
                p = q[u][d][1]
                first = x["listed"]
                assert first < DS[0] or first in IX
                features[u] = {
                    "price": p,
                    "parity": em[u][d][1],
                    "size": x["size"],
                    "age": -int(first.replace("-", "")),
                    "bucket": bucket(first, i),
                    "prior": p / q[u][DS[i - 6]][1] - 1
                    if DS[i - 6] in q[u] and first <= DS[i - 6]
                    else None,
                }
            prev_i = i
        if k not in features:
            r["status"] = "ineligible"
            continue
        pool = {u: x for u, x in features.items() if u not in events[i] or k == u}
        matched = pair(k, pool)
        if not matched:
            r["status"] = "few"
            continue
        a, b = matched
        prior = features[k]["prior"]
        ctrl = mean(pool[u]["prior"] for u in b) if prior is not None else None
        r.update(
            **{
                j: features[k][j]
                for j in ("price", "parity", "size", "bucket", "prior")
            },
            listed=info[k]["listed"],
            status="ok",
            A=" ".join(a),
            B=" ".join(b),
            B_prior=ctrl,
            weak=prior is not None and prior < min(0, ctrl),
        )
    return pd.DataFrame(log)


def sample(z):
    return sorted(
        z[z.status == "ok"].to_dict("records"),
        key=lambda t: hashlib.sha256(t["id"].encode()).hexdigest(),
    )[:50]


def verify(z, prefix):
    import pymupdf

    jobs = []
    CACHE.mkdir(exist_ok=True)
    with ThreadPoolExecutor(3) as pool:
        for t in sample(z):
            if not (CACHE / t["path"].split("/")[-1].lower()).exists():
                time.sleep(0.4)
            jobs.append((t, pool.submit(f.f.load, f.f.PDF + t["path"])))
    results = []
    for t, job in jobs:
        path = job.result()
        with pymupdf.open(path) as doc:
            text = re.sub(r"\s+", "", "".join(p.get_text() for p in doc))
        results.append(
            {
                "id": t["id"],
                "path": t["path"],
                "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
                "code": t["code"],
                "name": t["name"],
                "code_found": t["code"] in text,
                "name_found": t["name"] in text,
                "mentions": text.count("减持"),
            }
        )
    m.write(HERE / (prefix + "pdf.json"), results)
    print(
        Counter((r["code_found"], r["name_found"], r["mentions"] >= 2) for r in results)
    )


if __name__ == "__main__":
    chunks = m.read(HERE / "titles.json.gz")
    info, q, em, _ = market()
    if len(sys.argv) > 1:
        sys.path.append(sys.argv[1])
    for clean, prefix in [(False, "initial"), (True, "selection")]:
        frame = select(chunks, info, q, em, clean)
        frame.to_csv(HERE / (prefix + ".csv"), index=False)
        print(Counter(frame.status), flush=True)
        verify(frame, "initial_" if not clean else "")
