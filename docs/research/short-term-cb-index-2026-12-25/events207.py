"""Monthly cohorts use listing dates and signal-close information only."""

from collections import Counter
from datetime import date
from statistics import mean

import pandas as pd

from pcf207 import HERE, days, m, read, rolls, write

RULES = ["M1P", "M1Q", "M2P", "M2Q"]
FEE = 0.0015


def data():
    snap = read(m.SNAP)
    notices = read(m.NOTICE)["data"]
    info = {}
    for r in snap["cb_list"]:
        k = r["SECURITY_CODE"]
        if (
            not r["LISTING_DATE"]
            or k.startswith("404")
            or r["LISTING_DATE"][:10] > "2026-10-15"
        ):
            continue
        assert k not in info
        info[k] = {
            "listed": r["LISTING_DATE"][:10],
            "issue": r["VALUE_DATE"][:10],
            "size": r["ACTUAL_ISSUE_SCALE"],
            "notice": (notices.get(k) or [None])[0],
        }
    q = {}
    overlap = 0
    for pre in ("", "later_"):
        raw = read(m.OLD / (pre + "quotes.json.gz"))
        for k, rows in raw.items():
            quotes = q.setdefault(k, {})
            for d, o, c, v in rows:
                if min(o, c, v) <= 0:
                    continue
                if d in quotes:
                    assert quotes[d] == (o, c, v)
                    overlap += 1
                quotes[d] = (o, c, v)
    em = m.levels(snap, q, days()[-1])
    return info, q, em, overlap


def month_diff(d, s):
    return 12 * (int(d[:4]) - int(s[:4])) + int(d[5:7]) - int(s[5:7])


def tradable(info, q, em, k, d):
    x = info[k]
    return bool(
        x["size"]
        and x["size"] > 0
        and x["listed"] <= d
        and (not x["notice"] or x["notice"] > d)
        and m.good(q, em, k, d)
        and em[k][d][1] > 0
    )


def select(ds, info, q, em, d0, entry, age):
    d = ds[entry - 1]
    old = {}
    candidates = {}
    audit = Counter()
    for k, x in info.items():
        new = month_diff(d0, x["listed"]) == age
        seasoned = (
            x["listed"] <= ds[entry - 51]
            and (date.fromisoformat(d) - date.fromisoformat(x["issue"])).days <= 270
        )
        if not (new or seasoned):
            continue
        assert not (new and seasoned)
        if new:
            audit["calendar"] += 1
        if x["listed"] > d:
            if new:
                audit["not_yet_listed"] += 1
            continue
        if not tradable(info, q, em, k, d):
            audit["bad_new" if new else "bad_old"] += 1
            continue
        (candidates if new else old)[k] = [q[k][d][1], em[k][d][1], x["size"]]
    matched = {}
    for k, features in candidates.items():
        eligible = {c: v for c, v in old.items() if c[:2] == k[:2]}
        if len(eligible) < 3:
            audit["few_controls"] += 1
            continue
        rank = pd.DataFrame.from_dict({**eligible, k: features}, orient="index").rank(
            method="average"
        )
        distance = ((rank - rank.loc[k]) ** 2).sum(axis=1).to_dict()
        matched[k] = sorted(eligible, key=lambda c: (distance[c], c))[:3]
    audit["comparable"] = len(matched)
    return sorted(old), matched, dict(audit)


def trade(ds, quotes, entry, late=False):
    ref = quotes[ds[entry - 1]][1]
    cap = m.mill(ref) * 105 // 100
    i = entry + int(late)
    if late and ds[entry] in quotes:
        ref = quotes[ds[entry]][1]
    d = ds[i]
    if d >= m.CHANGE:
        cap = min(cap, m.bound(ref, True))
    row = {
        "entry": d,
        "cap": cap / 1000,
        "gross": 0.0,
        "net": 0.0,
        "double": 0.0,
        "last": 0.0,
        "status": "missing",
    }
    if d not in quotes:
        return row
    op, _, _ = quotes[d]
    if m.mill(op) > cap or (d >= m.CHANGE and m.mill(op) >= m.bound(ref, True)):
        row["status"] = "limit"
        return row
    marks = []
    for j in range(i, i + 16):
        day = ds[j]
        if day in quotes:
            sale, cl, _ = quotes[day]
            if j >= i + 5 and (day < m.CHANGE or m.mill(sale) > m.bound(ref, False)):
                break
            ref = cl
        if j == i + 15:
            sale = 0.0
            break
        marks.append(ref)
    ratio = sale / op
    return dict(
        row,
        buy=op,
        sell=sale,
        end=day,
        marks=marks,
        status="exit" if sale else "unresolved",
        gross=ratio - 1,
        net=ratio * (1 - FEE) / (1 + FEE) - 1,
        double=ratio * (1 - 2 * FEE) / (1 + 2 * FEE) - 1,
        last=(sale or ref) / op - 1,
    )


def main():
    ds = days()
    info, q, em, overlap = data()
    record = {}
    rows = []
    for rule in RULES:
        record[rule] = {}
        audit = Counter()
        for i in rolls(ds)[:-1]:
            d = ds[i]
            entry = i - 5 if rule[-1] == "P" else i
            old, matches, counts = select(ds, info, q, em, d, entry, int(rule[1]))
            audit.update(counts)
            names = sorted(matches) + old if matches else []
            trades = {k: trade(ds, q[k], entry) for k in names}
            late = {k: trade(ds, q[k], entry, True) for k in names}
            record[rule][d] = {
                "audit": counts,
                "old": old,
                "matches": matches,
                "trades": trades,
                "late": late,
            }
            for k, peers in matches.items():
                t = trades[k]
                row = {
                    "rule": rule,
                    "month": d[:7],
                    "roll": d,
                    "entry": ds[entry],
                    "code": k,
                    "listed": info[k]["listed"],
                    "size": info[k]["size"],
                    "status": t["status"],
                    "gross": t["gross"],
                    "net": t["net"],
                    "double": t["double"],
                    "late": late[k]["net"],
                    "late_status": late[k]["status"],
                }
                for key, group in [("A", old), ("B", peers)]:
                    for f in ["gross", "net", "last"]:
                        row[key + "_" + f] = mean(trades[c][f] for c in group)
                    row[key + "_late"] = mean(late[c]["gross"] for c in group)
                rows.append(row)
        print(rule, audit, flush=True)
    print("overlap", overlap)
    write(HERE / "orders.json.gz", record)
    frame = pd.DataFrame(rows)
    frame.to_csv(HERE / "events.csv", index=False)
    print(frame.groupby(["rule", "status"]).size())


if __name__ == "__main__":
    main()
