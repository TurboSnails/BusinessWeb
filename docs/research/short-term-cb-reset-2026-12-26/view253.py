"""Build an offline drill-down with links to individual filings."""

import json

from select253 import HERE, load

# isort: split
from events209 import read


def main():
    results = read(HERE / "results.json")
    lookup = {r["id"]: r for r in load("selection.csv")}
    rows = []
    for r in load("events.csv"):
        if r["rule"] != "F":
            continue
        u = lookup[r["id"]]
        rows.append(
            [
                r["kind"],
                r["entry"],
                r["code"],
                r["old"],
                r["new"],
                r["status"],
                r["before"],
                r["gap"],
                r["net"],
                float(r["net"]) - float(r["B_gross"]),
                u["path"],
                r["timing"],
            ]
        )
    data = json.dumps(
        [results, sorted(rows, key=lambda x: x[1], reverse=True)],
        ensure_ascii=False,
        allow_nan=False,
    )
    (HERE / "viewer.html").write_text(
        (HERE / "viewer.template")
        .read_text()
        .replace("__DATA__", data.replace("<", r"\u003c"))
    )


if __name__ == "__main__":
    main()
