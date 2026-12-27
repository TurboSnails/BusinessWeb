"""Switch the source of the signal without changing the contract being traded."""

import json
from pathlib import Path

import pandas as pd

P = Path(__file__).resolve().parent
orders = pd.read_csv(P / "orders.csv.gz")
data = {}
for key, g in orders.groupby("key"):
    data[key] = {}
    for name, d in [
        ("all", g),
        ("pre", g[g.day < 20210101]),
        ("post", g[g.day >= 20210101]),
        ("strict", g[g.strict]),
        ("monday", g[g.monday]),
        ("rest", g[~g.monday]),
        ("different", g[g.different]),
    ]:
        data[key][name] = {
            "n": len(d),
            "means": d[["gross", "feeOnly", "net", "double", "late", "worst", "fixed"]]
            .mean()
            .to_dict(),
            "trim": d.drop(d.net.nlargest(10).index).net.mean(),
            "years": {
                str(y): [len(v), v.net.mean()] for y, v in d.groupby(d.day // 10000)
            },
            "blocked": int(d.blocked.sum()),
            "missing": int(d.earlier.isna().sum()),
        }
(P / "viewer.html").write_text(
    (P / "viewer.tpl")
    .read_text()
    .replace("__DATA__", json.dumps(data, allow_nan=False, separators=(",", ":")))
)
