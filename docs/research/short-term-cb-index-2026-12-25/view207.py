"""Self-contained viewer of the historical portfolio including skipped signals."""

import json

import pandas as pd

from pcf207 import HERE, read
from stats207 import calendar, events


def export():
    full = read(HERE / "stress_books.json.gz")
    data = {}
    e = events()
    f = e[e.rule.eq("M1P")].merge(
        pd.read_csv(HERE / "lag.csv", dtype={"code": str}),
        on=["roll", "code"],
        validate="one_to_one",
    )
    signals = {m: [] for m in calendar()}
    for r in f.sort_values(["size", "code"], ascending=[False, True]).itertuples():
        signals[r.month].append([r.code, r.listed, r.first])
    for key, b in full.items():
        orders = {
            r["code"]: [r["entry"], r["end"], r["qty"], round(r["pnl"], 2)]
            for r in b["orders"]
        }
        assert len(orders) + len(b["skipped"]) + len(b["unfilled"]) == len(f)
        data[key] = {
            "orders": orders,
            "skipped": b["skipped"],
            "summary": b["summary"],
            "nav": [[d, round(v / 10000, 4)] for d, _, _, v in b["daily"]],
        }
    blob = json.dumps(
        [signals, data], ensure_ascii=False, separators=(",", ":"), allow_nan=False
    )
    (HERE / "viewer.html").write_text(
        (HERE / "template.html").read_text().replace("/*PAYLOAD*/null", blob)
    )


if __name__ == "__main__":
    export()
