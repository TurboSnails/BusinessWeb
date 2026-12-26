"""Portable Chinese disclosure explorer. Display costs and sensitivity on the same scale."""

from pathlib import Path

import pandas as pd

root = Path(__file__).resolve().parent
f = pd.read_csv(root / "events.csv.gz", dtype={"code": str, "id": str})
notes = pd.read_csv(root / "manual.csv", dtype={"id": str})
f = f.merge(
    notes[["id", "direction", "note"]], on="id", how="left", validate="one_to_one"
)
cols = [
    "id",
    "code",
    "date",
    "buy",
    "title",
    "path",
    "net",
    "style",
    "industry",
    "tape",
    "direction",
    "note",
    "status",
    "A",
    "C",
    "N",
    "D",
    "V",
    "F",
]
data = (
    f[cols]
    .to_json(orient="records", force_ascii=False, double_precision=12)
    .replace("<", "\\u003c")
)
template = (root / "viewer.template").read_text()
(root / "viewer.html").write_text(
    template.replace("/*ROWS*/", data).replace(
        "/*STATS*/", (root / "results.json").read_text()
    )
)
