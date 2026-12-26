"""Reuse L-248's tests. Split the close-to-open repricing from tradable gains."""

from bisect import bisect_left
from collections import Counter
from statistics import mean

import pandas as pd

from select253 import DS, HERE, IX, RULES, load, market

# isort: split
from events209 import write
from run248 import adjust, avg, compare, failures, reduce_book
from trade209 import FEE, book, trade


def before(series, day, entry):
    prior = DS[bisect_left(DS, day) - 1]
    if prior not in series or entry not in series:
        return None
    return series[entry][0] / series[prior][1] - 1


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
        prim, late = [{u: trade(q[u], i, 5, w) for u in names} for w in (0, 1)]
        a = prim[k]
        for u in names:
            prim[u]["before"] = before(q[u], r["day"], r["entry"])
        item = {
            s: r[s]
            for s in [
                "entry",
                "day",
                "id",
                "code",
                "kind",
                "timing",
                "old",
                "new",
                "price",
                "parity",
                "mom",
            ]
        }
        item.update(
            {
                s: a[s]
                for s in [
                    "net",
                    "gross",
                    "gap",
                    "before",
                    "status",
                    "daytime",
                    "double",
                    "last",
                ]
            }
        )
        item.update(
            late=late[k]["net"],
            marked=(1 + a["last"]) * (1 - FEE) / (1 + FEE) - 1
            if a["status"] == "unresolved"
            else a["net"],
        )
        for g, peers in groups.items():
            for field in ["gap", "before"]:
                vals = [prim[u][field] for u in peers]
                item[g + "_" + field] = mean(vals) if None not in vals else None
            for key in ["net", "gross", "last"]:
                item[g + "_" + key] = sum(prim[u][key] for u in peers) / 5
            item[g + "_late"] = sum(late[u]["gross"] for u in peers) / 5
        for rule in r["rules"]:
            rows.append({**item, "rule": rule})
            records.append(
                {
                    "rule": rule,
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


def reprice(x, field):
    both = x.dropna(subset=[field, "A_" + field, "B_" + field])
    y = both.groupby("entry").mean(numeric_only=True)
    return dict(
        n=len(both),
        days=len(y),
        value=avg(y[field]),
        **{g: avg(y[field] - y[g + "_" + field]) for g in "AB"},
    )


def main():
    records, z = build()
    results = {}
    accounts = {}
    for k in RULES:
        x = z[z.rule == k].copy()
        assert len(x)
        a = x.groupby("entry").mean(numeric_only=True)
        early = set(x.loc[x.timing == "early", "id"])
        sub = [r for r in records if r["rule"] == k]
        accounts[k] = {
            "primary": book(sub),
            "late": book(sub, "late"),
            "double": book(sub, fee=2 * FEE),
            "early": book([r for r in sub if r["id"] in early]),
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
            "early": len(early),
            "years": years,
            "gross": avg(a.gross),
            "net": avg(a.net),
            "median": a.net.median(),
            "gap": avg(a.gap.dropna()),
            "reprice": {field: reprice(x, field) for field in ("before", "gap")},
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
