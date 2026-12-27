"""Render a self-contained comparison of the two disclosure groups."""

import json
from pathlib import Path

import pandas as pd

HERE = Path(__file__).resolve().parent


def data():
    events = pd.read_csv(HERE / "events.csv.gz").dropna(
        subset=["style", "industry", "tape"]
    )
    tests = json.loads((HERE / "results.json").read_text())["tests"]
    payload = {}
    paired = json.loads((HERE / "comparison.json").read_text())
    for k, r in tests.items():
        x = events[events[k]].groupby("day").net.mean()
        annual = x.groupby(x.index.str[:4]).agg(["size", "mean"])
        a = r["account"]
        row = {
            key: r[key]
            for key in [
                "n",
                "matched",
                "dates",
                "net",
                "gross",
                "late",
                "holm",
                "watch",
            ]
        }
        row.update({ref: r[ref]["mean"] for ref in ["style", "industry", "tape"]})
        row.update(r["checks"])
        row.update(
            stress=r["audit"]["tape"]["stress"],
            gain=a["net_profit"] / 1e6,
            dd=a["maxdd"],
            buys=a["counts"].get("buys", 0),
            annual=annual.to_dict("index"),
        )
        if k in paired:
            row["sameDrop"] = paired[k]["full"]
        payload[k] = row
    return payload


if __name__ == "__main__":
    (HERE / "viewer.html").write_text(
        (HERE / "viewer.tpl")
        .read_text()
        .replace("__DATA__", json.dumps(data(), allow_nan=False))
    )
