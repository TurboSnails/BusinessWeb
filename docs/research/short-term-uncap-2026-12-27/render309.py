"""Build standalone linked comparisons."""

import json
from pathlib import Path

import pandas as pd

HERE = Path(__file__).resolve().parent


def render():
    data = {}
    e = pd.read_csv(HERE / "events.csv.gz", dtype={"code": str})
    peers = pd.read_csv(HERE / "peers.csv.gz", dtype={"code": str})
    pg = (
        peers[peers.ref == "tape"].groupby(["day", "code"]).gap.mean().rename("peerGap")
    )
    e = e.join(pg, on=["day", "code"]).dropna(subset=["style", "industry", "tape"])
    for k, r in json.loads((HERE / "results.json").read_text())["tests"].items():
        d = e[e[k]].groupby("day")[["ret", "net", "peerGap"]].mean()
        year = d.groupby(d.index.str[:4]).agg(
            n=("net", "size"), ret=("ret", "mean"), net=("net", "mean")
        )
        row = {
            key: r[key]
            for key in [
                "n",
                "matched",
                "positive",
                "dates",
                "gross",
                "early",
                "recent",
                "late",
                "median",
            ]
        }
        a = r["account"]
        row.update(r["path"])
        row.update({f: r[f]["mean"] for f in ["style", "industry", "tape"]})
        row.update(
            gain=a["net_profit"] / 1e6,
            dd=a["maxdd"],
            buys=a["counts"]["buys"],
            annual=year.to_dict("index"),
            peerGap=d.peerGap.mean(),
        )
        data[k] = row
    (HERE / "viewer.html").write_text(
        (HERE / "viewer.tpl")
        .read_text()
        .replace("__DATA__", json.dumps(data, allow_nan=False))
    )


if __name__ == "__main__":
    render()
