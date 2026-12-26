"""Generate a self-contained Chinese path viewer."""

import json
from pathlib import Path

import pandas as pd

root = Path(__file__).resolve().parent
f = pd.read_csv(root / "events.csv", dtype={"code": str, "stock": str})
f = f[f.converted].sort_values("prev_discount", ascending=False)
fields = [
    "rule",
    "entry",
    "code",
    "stock",
    "end",
    "prev_cb",
    "prev_stock",
    "cp",
    "buy",
    "stock_open",
    "stock_close",
    "sell",
    "qty",
    "units",
    "paid",
    "receipt",
    "prev_discount",
    "open_discount",
    "close_discount",
    "net",
    "blocked",
]
data = f[fields].to_json(orient="records", double_precision=12)
(root / "viewer.html").write_text(
    (root / "viewer.template")
    .read_text()
    .replace("/*EVENTS*/", data)
    .replace(
        "/*SUMMARY*/",
        json.dumps(
            json.loads((root / "results.json").read_text()), separators=(",", ":")
        ),
    )
)
