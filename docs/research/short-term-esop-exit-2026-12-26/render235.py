"""Build a standalone report using only allowlisted fields."""

from pathlib import Path

import pandas as pd

root = Path(__file__).resolve().parent
f = pd.read_csv(root / "events.csv.gz", dtype={"code": str, "id": str})
f = f.merge(
    pd.read_csv(root / "check.csv", dtype={"code": str, "id": str}),
    on=["code", "group", "id"],
    how="left",
    validate="one_to_one",
)
metrics = [
    "net",
    "late_net",
    "stress",
    *[c + s for c in ("style", "industry", "tape") for s in ("", "_late", "_double")],
]
rows = (
    f[
        [
            "date",
            "buy",
            "t",
            "code",
            "id",
            "title",
            "note",
            "evidence",
            "path",
            *"UWXAQV",
            *metrics,
        ]
    ]
    .to_json(orient="records", double_precision=14)
    .replace("<", chr(92) + "u003c")
)
html = (root / "viewer.template").read_text().replace("/*ROWS*/", rows)
cases = pd.read_csv(root / "cases.csv", dtype={"code": str, "id": str}).to_json(
    orient="records", double_precision=14
)
html = html.replace("/*CASES*/", cases).replace(
    "/*STATS*/", (root / "results.json").read_text()
)
(root / "viewer.html").write_text(html)
