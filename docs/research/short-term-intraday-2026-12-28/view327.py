"""Aggregate the archived ledger by rule and fee period for the offline chart."""

import json
from pathlib import Path

import pandas as pd

P = Path(__file__).resolve().parent
orders = pd.read_csv(P / "orders.csv.gz")
data = {}
for key, g in orders.groupby("key"):
    data[key] = {}
    for mode, d in [
        ("all", g),
        ("pre", g[g.day < 20230320]),
        ("post", g[g.day >= 20230320]),
    ]:
        top = d.loc[d.net.idxmax()]
        data[key][mode] = {
            "n": len(d),
            "fills": int(d["fill"].sum()),
            "blocked": int(d.blocked.sum()),
            "lateBlocked": int(d.lateBlocked.sum()),
            "means": d[["gross", "feeOnly", "net", "double", "late", "avg", "worst"]]
            .mean()
            .to_dict(),
            "top": str(top.day),
            "code": top.code,
            "best": float(top.net),
            "trim": d.drop(top.name).net.mean(),
            "pnl": d.pnl.sum(),
            "years": {
                str(y): [len(v), v.net.mean()] for y, v in d.groupby(d.day // 10000)
            },
        }
(P / "viewer.html").write_text(
    (P / "viewer.tpl")
    .read_text()
    .replace("__DATA__", json.dumps(data, allow_nan=False))
)
