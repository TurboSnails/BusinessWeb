"""Export a self-contained contribution and fill-uncertainty viewer."""

import json

from inverse259 import HERE, rows


def main():
    out = {}
    for k in ["7300", "7500"]:
        group = [r for r in rows(HERE / "orders.csv") if r["code"] == k]
        best = {x["buy"] for x in sorted(group, key=lambda a: -float(a["profit"]))[:3]}
        out[k] = [
            [
                r["buy"],
                int(r["qty"]),
                *[
                    float(r[x])
                    for x in (
                        "open",
                        "close",
                        "profit",
                        "double_profit",
                        "extra_profit",
                    )
                ],
                r["buy"] in best,
            ]
            for r in group
        ]
    (HERE / "viewer.html").write_text(
        (HERE / "viewer.template")
        .read_text()
        .replace("@DATA@", json.dumps(out, separators=(",", ":")))
    )


if __name__ == "__main__":
    main()
