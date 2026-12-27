"""Embedded paired outcomes and account paths, no quote API required."""

import json

import pandas as pd

from stats282 import HERE, load, m

f = load()
z = f[f.leg == "C"].set_index(["day", "code"])
rows = []
for r in pd.read_csv(HERE / "pairs.csv", dtype={"E": str, "L": str}).itertuples():
    pair = []
    for code in (r.E, r.L):
        t = z.loc[(r.day, code)]
        pair.append(
            [
                code,
                t.stock,
                t.signal,
                int(t.prev_premium),
                int(t.premium),
                *[
                    round(100 * t[x], 4) if pd.notna(t[x]) else None
                    for x in (
                        "stock_ret",
                        "cb_ret",
                        "equity_gap",
                        "cb_gap",
                        "equity_day",
                        "cb_day",
                        "net",
                    )
                ],
                t.status,
            ]
        )
    rows.append([r.day, *pair])
fixed = m.read(HERE / "accounts.json.gz")
var = m.read(HERE / "variable.json.gz")
traces = {
    k: [[round(v / 1e4, 4) for v in t["nav"]] for t in [path, var[k]]]
    for k, path in fixed["paths"].items()
}
data = {"rows": rows, "days": fixed["days"], "traces": traces}
(HERE / "viewer.html").write_text(
    (HERE / "viewer.tpl")
    .read_text()
    .replace("__PANEL__", json.dumps(data, separators=(",", ":"), allow_nan=False))
)
