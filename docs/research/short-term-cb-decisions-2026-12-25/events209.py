"""Date alignment, contemporaneous universe and same-day controls. No future prices."""

import hashlib
import re
from bisect import bisect_left, bisect_right
from collections import defaultdict
from datetime import datetime

import pandas as pd

from fetch209 import WORDS
from quotes209 import HERE, m, read, write

# isort: split
import events207 as e

DS = e.days()
IX = {d: i for i, d in enumerate(DS)}
RULES = [a + str(h) for a in "RPN" for h in (1, 5)]
DROP = "核查|意见|函|说明书|补充|更正|修订|调整.{0,25}期限|届满|到期|取消|撤回|否决|不提议|再次提示|第二次提示|第三次提示|风险提示|法律顾问|督导|英文版|更名|延期"


def keep(title, word):
    return bool(
        word in title
        and re.search("转债|可转换.{0,4}债券|转股", title)
        and "公告" in title
        and not re.search(DROP, title)
    )


def market():
    info, q, em, _ = e.data()
    snap = read(m.SNAP)
    for r in snap["cb_list"]:
        k = r["SECURITY_CODE"]
        if k in info:
            info[k].update(stock=r["CONVERT_STOCK_CODE"], name=r["SECURITY_NAME_ABBR"])
    add = read(HERE / "quotes.json.gz")
    extra = {}
    overlap = 0
    n = 0
    for k, rows in add.items():
        if k not in q:
            extra[k] = rows
        arr = q.setdefault(k, {})
        for d, o, c, v in rows:
            if min(o, c, v) <= 0:
                continue
            if d in arr:
                assert arr[d] == (o, c, v), (k, d, arr[d], (o, c, v))
                overlap += 1
            else:
                arr[d] = (o, c, v)
                n += 1
    em.update(m.levels(snap, extra, DS[-1]))
    return (
        info,
        q,
        em,
        {
            "requested": len(add),
            "missing": [k for k, v in add.items() if not v],
            "overlap": overlap,
            "extended": n,
        },
    )


def align(stamp, path):
    when = datetime.fromisoformat(stamp)
    day = max(stamp[:10], path.split("/")[1])
    first = bisect_left(DS, day)
    if DS[first] == stamp[:10] and (when.hour, when.minute) >= (9, 15):
        first += 1
    strict = bisect_right(DS, day)
    assert strict - first in [0, 1]
    return day, first, strict


def eligible(k, i, info, q, em):
    return (
        info[k]["listed"] <= DS[i - 21]
        and e.tradable(info, q, em, k, DS[i - 1])
        and DS[i - 21] in q[k]
    )


def rank_pairs(k, pool):
    a = sorted(
        (u for u in pool if u != k), key=lambda u: (abs(pool[k][1] - pool[u][1]), u)
    )[:5]
    same = {u: v for u, v in pool.items() if u[:2] == k[:2]}
    if len(same) < 6:
        return None
    x = pd.DataFrame.from_dict(same, orient="index").rank(method="average")
    dist = ((x - x.loc[k]) ** 2).sum(axis=1).to_dict()
    b = sorted((u for u in same if u != k), key=lambda u: (dist[u], u))[:5]
    return a, b


def collect(chunks, info, q, em):
    docs = {r["id"]: r for r in read(HERE / "unique.json")}
    companies = defaultdict(list)
    for k, x in info.items():
        companies[x["stock"]].append(k)
    log = []
    for part in chunks:
        word = part["key"]
        kind = "RPN"[WORDS.index(word)]
        for a in part["rows"]:
            title = a["title"]
            day, i, strict = align(a["stamp"], a["path"])
            item = dict(
                **a, kind=kind, day=day, entry=DS[i], strict=DS[strict], status="title"
            )
            log.append(item)
            if not keep(title, word):
                continue
            keys = [k for k in companies[a["stock"]] if info[k]["listed"] <= DS[i - 1]]
            named = [k for k in keys if info[k]["name"] in title]
            quoted = [k for k in keys if DS[i - 1] in q.get(k, {})]
            if len(named) > 1:
                named = [k for k in named if k in quoted]
            cand = named or quoted
            if len(cand) != 1:
                item["status"] = "ambiguous" if cand else "no_bond"
                continue
            k = cand[0]
            item.update(code=k, method="title" if named else "unique", status="pending")
            if not named:
                not_yet = [
                    u
                    for u in companies[a["stock"]]
                    if info[u]["listed"] > DS[i - 1] and info[u]["name"] in title
                ]
                if not_yet:
                    item["status"] = "prelisting"
                elif a["id"] in docs:
                    pdf = docs[a["id"]]
                    assert k == pdf["code"]
                    if not pdf.get("found") and pdf.get("codes"):
                        item["status"] = "wrong_pdf"
    log.sort(key=lambda v: (v["entry"], v["stamp"], v["id"]))
    last = {}
    decisions = defaultdict(set)
    byday = defaultdict(set)
    for v in log:
        if v["status"] != "pending":
            continue
        k = v["code"]
        day = v["entry"]
        i = IX[day]
        byday[day].add(k)
        decisions[day, k].add(v["kind"])
        pair = (k, v["kind"])
        if i - last.get(pair, -100) <= 10:
            v["status"] = "repeat"
        else:
            last[pair] = i
    features = {}
    for v in log:
        if v["status"] != "pending":
            continue
        k = v["code"]
        day = v["entry"]
        i = IX[day]
        if len(decisions[day, k]) > 1:
            v["status"] = "conflict"
            continue
        if not eligible(k, i, info, q, em):
            v["status"] = "ineligible"
            continue
        if day not in features:
            d = DS[i - 1]
            features[day] = {
                u: [
                    q[u][d][1],
                    em[u][d][1],
                    x["size"],
                    q[u][d][1] / q[u][DS[i - 21]][1] - 1,
                ]
                for u, x in info.items()
                if eligible(u, i, info, q, em)
            }
        pool = {u: x for u, x in features[day].items() if u not in byday[day] or u == k}
        match = rank_pairs(k, pool)
        if not match:
            v["status"] = "few"
            continue
        a, b = match
        v.update(
            status="ok",
            A=" ".join(a),
            B=" ".join(b),
            size=info[k]["size"],
            prev=DS[i - 1],
            price=pool[k][0],
            parity=pool[k][1],
        )
    return pd.DataFrame(log)


def sample(z):
    return pd.concat(
        [
            g.assign(
                digest=g.id.map(lambda x: hashlib.sha256(str(x).encode()).hexdigest())
            )
            .sort_values("digest")
            .head(15)
            for _, g in z[z.status.eq("ok")].groupby("kind")
        ]
    )


def load():
    return pd.read_csv(
        HERE / "selection.csv",
        dtype={k: str for k in ["code", "stock", "id"]},
        float_precision="round_trip",
    )


def main():
    info, q, em, summary = market()
    print(summary)
    x = collect(read(HERE / "notices.json.gz"), info, q, em)
    print(pd.crosstab(x.kind, x.status).to_string())
    print(pd.crosstab(x.kind, x.method))
    x.to_csv(HERE / "selection.csv", index=False)
    write(HERE / "data.json", summary)


if __name__ == "__main__":
    main()
