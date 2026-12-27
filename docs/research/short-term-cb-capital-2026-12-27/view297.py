"""Standalone daily inspection, cash and accrued coupons shown separately."""

import json
from collections import defaultdict

from check297 import DAYS, HERE, rows


def render():
    series = defaultdict(list)
    for x in rows("nav"):
        v = [int(x[c]) for c in ("cash", "value", "frozen", "coupon")]
        series[x["account"]].append(
            [round(z / 1e7) for z in [v[0], v[1] - v[2], v[2], v[3]]]
        )
    r = json.loads((HERE / "results.json").read_text())
    data = {
        "days": DAYS,
        "series": series,
        "changes": r["diff"],
        "stats": {
            k: [
                v["sales"],
                v["counts"].get("cash", 0),
                len(v["frozen"]),
                round(v["bridge"]),
            ]
            for k, v in r["accounts"].items()
        },
    }
    (HERE / "viewer.html").write_text(
        (HERE / "viewer.tpl")
        .read_text()
        .replace("__DATA__", json.dumps(data, separators=(",", ":")))
    )


if __name__ == "__main__":
    render()
