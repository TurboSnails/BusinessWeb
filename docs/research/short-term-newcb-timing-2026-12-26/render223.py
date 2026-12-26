"""Make the offline monthly comparison page from replayed fills."""

import json

import pandas as pd

from book223 import ROOT
from compare223 import data


def render():
    t, d = data()
    books = json.loads((ROOT / "books.json").read_text())
    months = pd.read_csv(ROOT / "months.csv")
    payload = {}
    for name, g in d.groupby("book"):
        period, bp, leg = name.split("_")
        frame = months[(months.period == period) & (months.bp == int(bp))]
        close = g.groupby(g.day.str[:7]).nav.last()
        assert frame.month.tolist() == close.index.tolist()
        f = t[t.book == name].sort_values(["entry", "code", "leg"])
        stats = books[name]
        payload[name] = {
            "stats": [
                stats[k] for k in ["trades", "cagr", "drawdown", "worst24", "avg"]
            ],
            "months": dict(
                zip(
                    frame.month,
                    zip(
                        close.round(2), frame[leg].round(4), frame[leg + "_ex"].round(4)
                    ),
                )
            ),
            "rows": [
                [
                    r.entry,
                    r.code,
                    r.leg,
                    r.status,
                    round(r.pnl, 2) if r.status == "fill" else 0,
                ]
                for r in f.itertuples()
            ],
        }
    html = (
        (ROOT / "viewer.template")
        .read_text()
        .replace(
            "__PAYLOAD__", json.dumps(payload, separators=(",", ":"), allow_nan=False)
        )
    )
    (ROOT / "viewer.html").write_text(html)


if __name__ == "__main__":
    render()
