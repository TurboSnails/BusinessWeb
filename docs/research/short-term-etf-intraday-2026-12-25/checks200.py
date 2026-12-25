"""Reconcile the two bar grids and the two excluded ChiNext orders."""

from collections import defaultdict
from copy import deepcopy
from statistics import mean

from intraday200 import (
    ALL,
    HERE,
    RULES,
    decisions,
    inputs,
    ledger,
    positions,
    read,
    trade,
    write,
)
from stats200 import rows


def main():
    ds, q, _ = inputs()
    base = decisions(ds, q)
    ref = positions(ds, q, base)
    alt = deepcopy(q)
    raw = read(HERE / "bars.json.gz")["30"]
    discrepancies = defaultdict(list)
    for k, a in raw.items():
        for j in range(0, len(a), 8):
            d = a[j][0][:10]
            i = ds.index(d)
            v = a[j][5] + a[j + 1][5]
            if v != q[k][i]["volume"]:
                discrepancies[d].append([k, q[k][i]["volume"], v])
            alt[k][i].update(
                bar=a[j][1],
                p1030=a[j + 1][4],
                volume=v,
                buy=a[j + 4][1],
                late=a[j + 6][1],
                sell=a[j + 2][1],
            )
    other = decisions(ds, alt)
    out = {
        "volume": discrepancies,
        "ratio_changes": [ds[i] for i, r in other.items() if r["v"] != base[i]["v"]],
        "decision_changes": [
            ds[i] for i, r in other.items() if r["picks"] != base[i]["picks"]
        ],
    }
    altpos = positions(ds, alt, other)
    out["grid_profit"] = {
        k: ledger(ds, alt, other, altpos, k)["summary"]["profit"] for k in [*RULES, ALL]
    }
    z = deepcopy(ref)
    diff = []
    for i, s in ref.items():
        for point in ["buy", "late"]:
            p = trade(q["159915"], i, point, 0.195)
            if p != s["159915"][point]:
                z[i]["159915"][point] = p
                diff.append(
                    {"date": ds[i], "entry": point, "old": s["159915"][point], "new": p}
                )
    out["changed_quotes"] = diff
    table = rows(ds, q, base, z)
    old = rows(ds, q, base, ref)
    out["guard"] = {}
    for k in [*RULES, ALL]:
        book = ledger(ds, q, base, z, k)
        out["guard"][k] = {
            "account": book["summary"],
            "avg": table[table.rule == k].net.mean(),
            "before": old[old.rule == k].net.mean(),
        }
    by_year = {}
    for r in RULES:
        sub = old[old.rule == r]
        by_year[r] = {
            yr: {"net": g.net.mean(), "n": len(g)}
            for yr, g in sub.groupby(sub.date.str[:4])
        }
    out["annual"] = by_year
    u = old[old.rule == "U+"]
    out["positive_case"] = {
        "top_two": u.nlargest(2, "net").date.tolist(),
        "rest": mean(u.nsmallest(len(u) - 2, "net").net),
    }
    write(HERE / "checks.json", out)


if __name__ == "__main__":
    main()
