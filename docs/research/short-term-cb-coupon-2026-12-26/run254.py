"""Interest-day trades, matched peers and date-block tests."""

import sys
from collections import Counter

import pandas as pd

from select254 import HERE, IX, RULES, load, market
from trade254 import FEE, book, trade

sys.path.insert(0, str(HERE.parent / "short-term-cb-rating-2026-12-26"))
# isort: split
from events209 import write
from run248 import adjust, avg, compare, failures, reduce_book


def build():
    _, q, _, _ = market()
    records = []
    rows = []
    for r in load("selection.csv"):
        if r["status"] != "ok":
            continue
        k = r["code"]
        i = IX[r["entry"]]
        groups = {g: r[g].split() for g in "AB"}
        names = sorted({k, *groups["A"], *groups["B"]})
        h = 1 if r["rules"][0] == "C" else 5
        prim, late = [
            {
                u: trade(q[u], i, h, w, IX[r["ex"]], float(r["coupon"]))
                if u == k
                else trade(q[u], i, h, w)
                for u in names
            }
            for w in (0, 1)
        ]
        a = prim[k]
        item = {
            s: r[s]
            for s in ["entry", "ex", "day", "year", "coupon", "id", "code", "price"]
        }
        item.update(
            {
                s: a[s]
                for s in [
                    "net",
                    "gross",
                    "gap",
                    "price_only",
                    "after_tax",
                    "interest",
                    "status",
                    "daytime",
                    "double",
                    "last",
                ]
            }
        )
        marked = a["net"]
        if a["status"] == "unresolved":
            ref = a["buy"] * (1 + a["last"]) - a["interest"]
            marked = (ref * (1 - FEE) + 0.8 * a["interest"]) / (
                a["buy"] * (1 + FEE)
            ) - 1
        item.update(late=late[k]["net"], marked=marked)
        for g, peers in groups.items():
            for key in ["net", "gross", "last"]:
                item[g + "_" + key] = sum(prim[u][key] for u in peers) / 5
            item[g + "_late"] = sum(late[u]["gross"] for u in peers) / 5
        for rule in r["rules"]:
            rows.append({**item, "rule": rule})
            records.append(
                {
                    "rule": rule,
                    "ex": r["ex"],
                    "id": r["id"],
                    "code": k,
                    "size": float(r["size"]),
                    **groups,
                    "primary": prim,
                    "late": late,
                }
            )
    write(HERE / "orders.json.gz", records)
    z = pd.DataFrame(rows)
    z.to_csv(HERE / "events.csv", index=False)
    return records, z


def main():
    records, z = build()
    results = {}
    accounts = {}
    for k in RULES:
        x = z[z.rule == k].copy()
        assert len(x)
        a = x.groupby("entry").mean(numeric_only=True)
        x["timing"] = "early"  # all selected filings passed the date cutoff
        sub = [r for r in records if r["rule"] == k]
        accounts[k] = {
            "primary": book(sub),
            "late": book(sub, "late"),
            "double": book(sub, fee=2 * FEE),
        }
        unavailable = sum(
            t["status"] == "unresolved"
            for r in sub
            for mode in ("primary", "late")
            for t in r[mode].values()
        )
        years = {}
        for y, v in a.groupby(a.index.str[:4]):
            years[y] = {
                "days": len(v),
                "net": avg(v.net),
                "A": avg(v.net - v.A_gross),
                "B": avg(v.net - v.B_gross),
            }
        r = {
            "n": len(x),
            "days": len(a),
            "bonds": x.code.nunique(),
            "years": years,
            "gross": avg(a.gross),
            "net": avg(a.net),
            "median": a.net.median(),
            "gap": avg(a.gap.dropna()),
            "price_only": avg(a.price_only),
            "after_tax": avg(a.after_tax),
            "win": avg(a.net > 0),
            "fill": avg(x.status.isin(["exit", "unresolved"])),
            "statuses": dict(Counter(x.status)),
            "double": avg(a.double),
            "late": avg(a.late),
            "marked": avg(a.marked),
            "unresolved": unavailable,
            "accounts": {label: reduce_book(b) for label, b in accounts[k].items()},
            "A": compare(x, "A"),
            "B": compare(x, "B"),
        }
        stress = x.loc[x.ex != "2020-02-03"].groupby("entry").mean(numeric_only=True)
        r["omit_closure"] = {
            "net": avg(stress.net),
            "A": avg(stress.net - stress.A_gross),
            "B": avg(stress.net - stress.B_gross),
        }
        r["p"] = max(r["A"]["p"], r["B"]["p"])
        results[k] = r
    adjust(results)
    for k, r in results.items():
        r["failures"] = failures(r)
        r["watch"] = not r["failures"]
        print(
            k,
            r["n"],
            r["days"],
            r["net"],
            r["A"]["diff"],
            r["B"]["diff"],
            r["holm"],
            r["watch"],
        )
    write(HERE / "accounts.json.gz", accounts)
    write(HERE / "results.json", results)


if __name__ == "__main__":
    main()
