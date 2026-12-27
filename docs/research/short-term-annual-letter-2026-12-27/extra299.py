"""Event and account overlap, and supplemental source sampling."""

import csv
import gzip
import json
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor

from titles299 import HERE, source


def rows(name):
    with gzip.open(HERE / (name + ".csv.gz"), "rt") as f:
        return list(csv.DictReader(f))


def supplement():
    from pdf299 import CACHE, doc

    CACHE.mkdir(exist_ok=True, parents=True)
    e = {(r["code"], r["buy"]): r for r in rows("events")}
    orders = rows("orders")
    history = defaultdict(list)
    for r in source()[0]:
        history[r["code"], r["stamp"][:4]].append(r)
    chosen = {}
    for key in ["D2", "R2"]:
        group = [r for r in orders if r["rule"] == key]
        for r in sorted(
            group, key=lambda t: (-abs(float(t["pnl"])), t["buy"], t["code"])
        )[:5]:
            t = e[r["code"], r["buy"]]
            assert t[key] == "True"
            for a in history[t["code"], t["year"]]:
                if a["stamp"][:10] <= t["date"]:
                    chosen[a["id"]] = {
                        **a,
                        "date": a["stamp"][:10],
                        "rule": a["kind"],
                        "paired": "",
                    }
    with ThreadPoolExecutor(4) as pool:
        out = list(pool.map(doc, chosen.values()))
    (HERE / "extra-pdf.json").write_text(
        json.dumps(out, indent=2, ensure_ascii=False) + "\n"
    )
    print(len(out))


def overlap():
    import pandas as pd

    e = pd.DataFrame(rows("events"))
    orders = pd.DataFrame(rows("orders"))
    cols = ["net", "style", "industry", "tape"]
    e[cols] = e[cols].astype(float)
    orders.pnl = orders.pnl.astype(float)
    data = {}
    group = {}
    for k in ["D2", "R2"]:
        a = e[e[k] == "True"]
        d = a.groupby("day")[cols].mean()
        group[k] = a.merge(
            orders[orders.rule == k], on=["buy", "code"], how="left", validate="1:1"
        )
        data[k] = {
            "yearEqual": d.groupby(d.index.str[:4]).mean().mean().to_dict(),
            "eventEqual": a[cols].mean().to_dict(),
            "drop5": d.drop(d.net.nlargest(5).index).mean().to_dict(),
            "without": {
                y: d[d.index.str[:4] != y].mean().to_dict() for y in sorted(set(a.year))
            },
            "days": d.groupby(d.index.str[:4]).size().to_dict(),
        }
    p = group["D2"].merge(
        group["R2"], on=["code", "year"], suffixes=("_d", "_r"), validate="1:1"
    )
    p["simultaneous"] = p.t_r.astype(int) - p.t_d.astype(int) < 10
    both = p.dropna(subset=["pnl_d", "pnl_r"])
    same = both[both.buy_r < both.sell_d]
    assert (both.buy_d < both.buy_r).all()
    data["link"] = {
        "events": len(p),
        "intersect": int(p.simultaneous.sum()),
        "both": len(both),
        "positions": len(same),
        "pnlD": same.pnl_d.sum(),
        "pnlR": same.pnl_r.sum(),
    }
    p[
        [
            "year",
            "code",
            "id_d",
            "id_r",
            "buy_d",
            "sell_d",
            "buy_r",
            "sell_r",
            "pnl_d",
            "pnl_r",
            "simultaneous",
        ]
    ].to_csv(HERE / "overlap.csv", index=False)
    (HERE / "extra.json").write_text(json.dumps(data, indent=2, allow_nan=False) + "\n")
    print(data["link"])


if __name__ == "__main__":
    import sys

    if len(sys.argv) > 1:
        supplement()
    else:
        overlap()
