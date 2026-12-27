"""Generate an offline ticket inspector for every prequalified limit basket."""

import json

from source308 import ROOT, load, read


def build():
    d = read("chains.json.gz")
    bounds = {(v["key"], v["ym"]): v for v in load("bounds.json.gz")}
    stats = load("results.json")
    groups = {}
    orders = []
    for r in load("events.json.gz"):
        g = r["key"]
        groups[g] = {
            k: {
                a: stats[g + k][a]
                for a in [
                    "months",
                    "sent",
                    "full",
                    "partial",
                    "mean",
                    "average",
                    "double",
                    "drop3",
                ]
            }
            for k in "AB"
        }
        if not r["B"]["sent"]:
            continue
        b = bounds[g, r["ym"]]
        legs = []
        for j, code in enumerate(r["ids"]):
            z = d[r["ym"]][r["entry"]][code]
            legs.append(
                {
                    "code": code,
                    "low": z[2],
                    "high": z[1],
                    "open": z[0],
                    "limit": b["limits"][j] / 100,
                    "side": r["sign"] * (1 if j == 1 else -1),
                    "qty": r["units"] if j else 1,
                    "fill": r["B"]["fills"][j],
                    "blocked": code in b["unreachable"],
                }
            )
        orders.append(
            {
                "id": g + r["ym"],
                "key": g,
                "day": r["entry"],
                "expiry": r["expiry"],
                "legs": legs,
                "opened": r["A"]["net"],
                "net": r["B"]["net"],
                "gross": r["B"]["gross"],
                "spread": r["spread"],
                "n": r["B"]["n"],
                "settle": r["marks"][r["expiry"]][0] / 100,
            }
        )
    payload = json.dumps(
        {"groups": groups, "orders": sorted(orders, key=lambda z: (z["net"], z["id"]))},
        separators=(",", ":"),
    )
    (ROOT / "viewer.html").write_text(
        (ROOT / "viewer.tpl").read_text().replace("__DATA__", payload)
    )


if __name__ == "__main__":
    build()
