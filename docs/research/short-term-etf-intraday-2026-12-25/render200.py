"""Build a self-contained contribution and cost viewer from archived trades."""

import csv
import json

from intraday200 import HERE, RULES, read


def render():
    z = read(HERE / "signals.json.gz")
    ix = {s: i for i, s in enumerate(z["days"])}
    out = {k: [] for k in RULES}
    for r in csv.DictReader((HERE / "events.csv").read_text().splitlines()):
        if r["rule"] not in out:
            continue
        day = str(ix[r["date"]])
        cash = 0.0
        for k in r["picks"].split(","):
            p = z["positions"][day][k]["buy"]
            if p:
                cash += p["cash"] / p["buy"]
        out[r["rule"]].append(
            [
                r["date"],
                *[
                    float(r[k])
                    for k in ["afternoon", "overnight", "morning", "gross", "fill"]
                ],
                cash / len(r["picks"].split(",")),
            ]
        )
    data = json.dumps(out, separators=(",", ":"), allow_nan=False)
    (HERE / "inspect.html").write_text(
        (HERE / "inspect.template").read_text().replace("/*DATA*/", data)
    )


if __name__ == "__main__":
    render()
