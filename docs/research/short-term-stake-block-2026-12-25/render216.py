"""Offline drilldown. Only numerical fields, date labels and security codes."""

import pandas as pd

from source216 import HERE

fields = [
    "code",
    "trade",
    "date",
    "buy",
    "B",
    "I",
    "R",
    "M",
    "U",
    "equal",
    "qty",
    "sold",
    "fullV",
    "V",
    "priorV",
    "overlap",
    "status",
    "net",
    "premium",
    "paid_more",
    "style",
    "industry",
    "tape",
]
e = pd.read_csv(HERE / "events.csv.gz", dtype={"code": str})
assert e.code.str.fullmatch("[0-9]{6}").all()
payload = e[fields].to_json(orient="records", double_precision=15)
assert "<" not in payload
(HERE / "viewer.html").write_text(
    (HERE / "viewer.template").read_text().replace("DATASET", payload)
)
