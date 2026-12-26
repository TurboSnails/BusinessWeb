"""Offline drill-down. No strategy tuning or new signal generation."""

import json

from input255 import HERE, m


def main():
    stats = m.read(HERE / "results.json")
    data = {}
    for case, books in m.read(HERE / "books.json.gz").items():
        full = books["NMR"]
        data[case] = {
            "days": [d[0] for d in full["nav"]],
            "stats": stats[case],
            "paths": {
                b: [round(r[-1] / 1e6) for r in z["nav"]] for b, z in books.items()
            },
            "tickets": [
                [
                    r["code"],
                    r["entry"],
                    r["leg"],
                    r["wanted"],
                    r["qty"],
                    r["target"],
                    r["end"],
                    r["delay"],
                    round(r["pnl"] / 1e6),
                    len(r["sales"]),
                ]
                for r in full["orders"]
                if r["status"] == "fill"
            ],
        }
    (HERE / "viewer.html").write_text(
        (HERE / "viewer.template")
        .read_text()
        .replace("__DATA__", json.dumps(data, separators=(",", ":"), allow_nan=False))
    )


if __name__ == "__main__":
    main()
