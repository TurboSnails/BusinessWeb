"""Embed only aggregates and representative ordinary pairs, never all the raw rows."""

import json
from pathlib import Path

import pandas as pd

HERE = Path(__file__).resolve().parent


def examples(g):
    z = g[~g.bad & ~g.blocked].sort_values(["net", "date", "code"])
    return [
        {
            k: r[k]
            for k in [
                "code",
                "buy",
                "ex",
                "date",
                "late",
                "p",
                "q",
                "cash",
                "close",
                "net",
            ]
        }
        for r in (z.iloc[round((len(z) - 1) * x)] for x in (0.05, 0.5, 0.95))
    ]


def main():
    a = pd.read_csv(HERE / "lots.csv.gz", dtype={"code": str})
    tests = json.loads((HERE / "results.json").read_text())["tests"]
    for key, r in tests.items():
        g = a if key == "A" else a[a.high]
        r["examples"] = examples(g)
        for year, y in r["annual"].items():
            y["examples"] = examples(g[g.date.str.startswith(year)])
    markup = (
        (HERE / "viewer.tpl")
        .read_text()
        .replace("__DATA__", json.dumps(tests, allow_nan=False, separators=(",", ":")))
    )
    (HERE / "viewer.html").write_text(markup)


if __name__ == "__main__":
    main()
