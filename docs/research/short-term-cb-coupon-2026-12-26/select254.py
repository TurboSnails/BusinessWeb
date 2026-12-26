"""Choose dated interest events and peers without future prices."""

import csv
import re
from bisect import bisect_left
from collections import Counter, defaultdict
from datetime import date, timedelta
from hashlib import sha256

from fetch254 import HERE, f

# isort: split
from events209 import DS, IX, eligible, m, market, rank_pairs, read

RULES = "CHPR"


def load(name):
    with (HERE / name).open() as stream:
        return list(csv.DictReader(stream))


def save(name, rows):
    with (HERE / name).open("w", newline="") as stream:
        writer = csv.DictWriter(stream, list(rows[0]), lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)


def terms(text):
    text = re.sub(r"不超过\s*\d+(?:\.\d+)?\s*%", "", text or "")
    rates = [float(x) for x in re.findall(r"(\d+(?:\.\d+)?)\s*%", text)]
    if len(rates) in (5, 6) and min(rates) > 0 and rates == sorted(rates):
        return rates
    return []


def calendar():
    rows = []
    for r in read(m.SNAP)["cb_list"]:
        k = r["SECURITY_CODE"]
        if (
            not r["LISTING_DATE"]
            or k.startswith("404")
            or not r["VALUE_DATE"]
            or r["VALUE_DATE"][:4] < "2012"
            or r["PAR_VALUE"] != 100
        ):
            continue
        rates = terms(r["INTEREST_RATE_EXPLAIN"])
        issue = r["VALUE_DATE"][:10]
        for y, rate in enumerate(rates, 1):
            d = str(int(issue[:4]) + y) + "-" + r["PAY_INTEREST_DAY"]
            i = bisect_left(DS, d)
            if not 2 <= i < len(DS):
                continue
            rows.append(
                {
                    "code": k,
                    "name": r["SECURITY_NAME_ABBR"],
                    "stock": r["CONVERT_STOCK_CODE"],
                    "issue": issue,
                    "year": y,
                    "coupon": rate,
                    "anniversary": d,
                    "ex": DS[i],
                    "maturity": y == len(rates),
                }
            )
    return rows


def events():
    index = defaultdict(dict)
    for chunk in f.read(HERE / "search0.json.gz"):
        for v in chunk["rows"]:
            t = v["title"]
            if (
                "付息" not in t
                or not re.search("转债|可转换|转[0-9]", t)
                or re.search(
                    "到期|兑付|更正|补充|可交换|本息|取消|修订|受托|法律意见", t
                )
            ):
                continue
            if not re.fullmatch(
                r"finalpage/[0-9-]+/\d+\.pdf", v["path"], re.IGNORECASE
            ):
                continue
            index[v["stock"]][v["id"]] = dict(
                v, day=max(v["stamp"][:10], v["path"].split("/")[1])
            )
    matches = defaultdict(list)
    dates = calendar()
    names = defaultdict(set)
    for r in dates:
        names[r["stock"]].add(r["name"])
    for r in dates:
        if r["maturity"] or not "2018-01-03" <= r["ex"] <= "2026-10-30":
            continue
        lo = str(date.fromisoformat(r["ex"]) - timedelta(days=20))
        for v in index[r["stock"]].values():
            if not lo <= v["day"] <= DS[IX[r["ex"]] - 2]:
                continue
            named = {n for n in names[r["stock"]] if n and n in v["title"]}
            if named and r["name"] not in named:
                continue
            matches[v["id"]].append(
                dict(
                    **r,
                    **{k: v[k] for k in ("day", "id", "path", "title")},
                    match="name" if named else "window",
                )
            )
    ambiguous = [row for group in matches.values() if len(group) > 1 for row in group]
    if ambiguous:
        save("ambiguous.csv", ambiguous)
    rows = {}
    for group in matches.values():
        if len(group) != 1:
            continue
        r = group[0]
        key = r["code"], r["ex"]
        if key not in rows or (r["day"], r["id"]) < (rows[key]["day"], rows[key]["id"]):
            rows[key] = r
    data = sorted(rows.values(), key=lambda r: (r["ex"], r["code"]))
    save("schedule.csv", data)
    groups = defaultdict(list)
    for r in data:
        groups[r["ex"][:4], r["code"][:2]].append(r)
    sample = []
    for group in groups.values():
        sample.extend(
            sorted(group, key=lambda r: sha256(r["id"].encode()).hexdigest())[:12]
        )
    save("sample.csv", sample)
    print(len(data), len(ambiguous), len(sample), Counter(r["match"] for r in data))


def select():
    info, q, em, _ = market()
    avoid = defaultdict(set)
    for r in calendar():
        for j in range(IX[r["ex"]] - 16, IX[r["ex"]] + 1):
            avoid[j].add(r["code"])
    rows = []
    pool = {}
    for r in load("schedule.csv"):
        for kind, offset in [("C", -1), ("P", 0)]:
            i = IX[r["ex"]] + offset
            d = DS[i - 1]
            k = r["code"]
            high = ("H" if kind == "C" else "R") if float(r["coupon"]) >= 1 else ""
            row = dict(
                r,
                entry=DS[i],
                rules=kind + high,
                price="",
                size="",
                A="",
                B="",
                status="ineligible",
            )
            rows.append(row)
            if k not in info or not eligible(k, i, info, q, em):
                continue
            if i not in pool:
                pool[i] = {
                    u: [
                        q[u][d][1],
                        em[u][d][1],
                        x["size"],
                        q[u][d][1] / q[u][DS[i - 21]][1] - 1,
                    ]
                    for u, x in info.items()
                    if eligible(u, i, info, q, em)
                }
            universe = pool[i]
            row.update(price=universe[k][0], size=universe[k][2])
            peers = rank_pairs(
                k, {u: x for u, x in universe.items() if u not in avoid[i] or u == k}
            )
            if peers is None:
                row["status"] = "few"
                continue
            a, b = peers
            row.update(A=" ".join(a), B=" ".join(b), status="ok")
    save("selection.csv", rows)
    print(
        Counter(r["status"] for r in rows),
        Counter(k for r in rows if r["status"] == "ok" for k in r["rules"]),
    )


if __name__ == "__main__":
    import sys

    if "--events" in sys.argv:
        events()
    else:
        select()
