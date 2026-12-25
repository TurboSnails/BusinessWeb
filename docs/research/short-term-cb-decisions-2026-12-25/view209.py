"""Generate a local HTML comparison using frozen account and disclosure records."""

import json
import re

from events209 import HERE, RULES, load, read
from stats209 import events


def main():
    a = read(HERE / "accounts.json.gz")
    stats = read(HERE / "results.json")
    names = load()
    names = names[names.status.eq("ok")].set_index("id")
    x = events()
    out = {}
    for k in RULES:
        primary = a[k]["primary"]
        cases = {}
        for tag, b in a[k].items():
            s = b["summary"]
            cases[tag] = {
                "ann": s["annual"],
                "dd": s["dd"],
                "n": s["n"],
                "profit": s["profit"],
                "nav": [round(d[-1] / 10000, 3) for d in b["daily"]],
            }
        lookup = x[x.rule.eq(k)].set_index("id")
        orders = []
        for r in primary["orders"]:
            u = names.loc[r["id"]]
            assert re.fullmatch(
                r"finalpage/[0-9-]+/[0-9]+[.]PDF", u.path, re.IGNORECASE
            )
            orders.append(
                [
                    r["code"],
                    r["entry"],
                    r["end"],
                    round(r["pnl"], 2),
                    round(lookup.loc[r["id"], "gap"] * 100, 3),
                    u.path,
                ]
            )
        out[k] = {
            "gap": stats[k]["gap"],
            "net": stats[k]["net"],
            "holm": stats[k]["holm"],
            "days": stats[k]["days"],
            "n": stats[k]["n"],
            "orders": orders,
            "cases": cases,
        }
    blob = json.dumps(
        [[d[0] for d in a["R5"]["primary"]["daily"]], out],
        separators=(",", ":"),
        allow_nan=False,
    )
    (HERE / "viewer.html").write_text(
        (HERE / "template.html").read_text().replace("/*DATA*/null", blob)
    )


if __name__ == "__main__":
    main()
