"""Portable Chinese disclosure explorer. Display costs and sensitivity on the same scale."""

from pathlib import Path

import pandas as pd

root = Path(__file__).resolve().parent
f = pd.read_csv(root / "events.csv.gz", dtype={"code": str, "id": str})
notes = pd.read_csv(root / "manual.csv", dtype={"id": str})
notes = pd.concat(
    [pd.read_csv(root / "volume.csv", dtype={"id": str}), notes]
).drop_duplicates("id")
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
    "W",
    "R",
    "U",
    "t",
    "V",
    "F",
]
assert not f[["style", "industry", "tape"]].isna().any().any()
data = (
    f[cols]
    .to_json(orient="records", force_ascii=False, double_precision=12)
    .replace("<", "\\u003c")
)
case = pd.read_csv(root / "pattern_case.csv")
template = (
    (root / "viewer.template")
    .read_text()
    .replace("/*CASE*/", case[case.pattern].to_json(orient="records"))
)
(root / "viewer.html").write_text(
    template.replace("/*ROWS*/", data).replace(
        "/*STATS*/", (root / "results.json").read_text()
    )
)
