"""Embed only the four pre-specified cases and matched aggregates, online or offline."""

import json
from pathlib import Path

import pandas as pd

from seats289 import base

ROOT = Path(__file__).resolve().parent


def cases(e, p):
    out = {}
    for k in ["P0", "P2"]:
        matched = e.iloc[
            p.loc[(p.rule == k) & (p["mode"] == "main"), "row"]
        ].sort_values(["day", "code"])
        out[k] = {}
        for s in ["PP", "PN"]:
            g = matched[matched.rule == s]
            if g.empty:
                continue
            h = g.iloc[0]
            out[k][s] = {
                "code": h.code,
                "day": h.day,
                "why": h.why,
                "total": h.boardNet,
                "inst": h.orgNet,
                "den": h.amount,
            }
    return out


def charts(items):
    codes = sorted({v["code"] for d in items.values() for v in d.values()})
    raw = pd.read_parquet(
        base.store.market_dir("cn") / "prices.parquet",
        columns=["date", "code", "open", "high", "low", "close", "volume"],
        filters=[
            ("code", "in", codes),
            ("date", ">=", pd.Timestamp("2009-01-01")),
            ("date", "<", base.CUT),
        ],
    )
    for k, d in items.items():
        for case in d.values():
            frame = (
                raw[(raw.code == case["code"]) & (raw.date <= case["day"])]
                .sort_values("date")
                .tail(3 if k == "P0" else 11)
            )
            assert (
                len(frame) == (3 if k == "P0" else 11)
                and frame.volume.min() > 0
                and str(frame.date.iloc[-1].date()) == case["day"]
            )
            case["bars"] = [
                [str(r.date.date()), r.open, r.high, r.low, r.close, int(r.volume)]
                for r in frame.itertuples()
            ]
    return items


def build(e, p, data):
    info = {
        k: {
            n: {
                "n": v[n]["n"],
                "hit": v[n]["inst"]["hit"],
                "other": v[n]["inst"]["control"],
                "ci": v[n]["inst"]["ci"],
            }
            for n in ["main", "sameBoard", "previous", "before", "after", "SH", "SZ"]
        }
        for k, v in data.items()
    }
    rows = {"summary": info, "examples": charts(cases(e, p))}
    return (
        (ROOT / "viewer.tpl")
        .read_text()
        .replace("__DATA__", json.dumps(rows, ensure_ascii=False, allow_nan=False))
    )


if __name__ == "__main__":
    (ROOT / "viewer.html").write_text(
        build(
            pd.read_csv(ROOT / "events.csv.gz", dtype={"code": str}),
            pd.read_csv(ROOT / "pairs.csv.gz"),
            json.loads((ROOT / "results.json").read_text())["directions"],
        )
    )
