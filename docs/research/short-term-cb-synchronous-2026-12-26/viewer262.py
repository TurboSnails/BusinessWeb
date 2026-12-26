"""Generate a local comparison of matched profit and capital-constrained orders."""

import json

from fetch262 import HERE, load


def main():
    totals = json.loads((HERE / "results.json").read_text())
    common = json.loads((HERE / "capacity.json").read_text())
    chart = {}
    for label, z in totals.items():
        if label not in common:
            continue

        def rows(file, cols, label=label):
            return [
                [
                    r[c]
                    if c
                    in ("month", "code", "peers", "entry", "worst_code", "day", "time")
                    else round(float(r[c]), 5)
                    for c in cols
                ]
                for r in load(HERE / file)
                if r["scenario"] == label
            ]

        chart[label] = {
            "monthly": rows(
                "monthly.csv", ["month", "raw", "eto", "etf", "mix", "m_mix", "other"]
            ),
            "limits": rows("common.csv", ["month", "pnl", "vs_old", "vs_etf"]),
            "orders": rows(
                "capacity.csv",
                [
                    "entry",
                    "code",
                    "peers",
                    "weight",
                    "cost",
                    "pnl",
                    "vs_old",
                    "worst_code",
                    "day",
                    "time",
                    "ratio",
                ],
            ),
            "uncertainty": {
                k: [z[k]["lo"], z[k]["hi"]]
                for k in ("raw", "eto", "etf", "mix", "m_mix")
            },
            "common": common[label],
        }
    (HERE / "viewer.html").write_text(
        (HERE / "viewer.template")
        .read_text()
        .replace("__DATA__", json.dumps(chart, separators=(",", ":")))
    )


if __name__ == "__main__":
    main()
