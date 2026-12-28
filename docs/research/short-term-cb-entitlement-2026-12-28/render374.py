import csv
import json
from pathlib import Path

home = Path(__file__).resolve().parent
with (home / "events.csv").open() as f:
    rows = list(csv.DictReader(f))
for x in rows:
    for key in ["days", "exercise"]:
        x[key] = int(x[key])
    for key in ["net", "discount", "cost", "opening"]:
        x[key] = float(x[key])
template = (home / "viewer.tpl").read_text()
assert template.count("__DATA__") == 1
(home / "viewer.html").write_text(
    template.replace(
        "__DATA__",
        json.dumps(
            rows[::-1], ensure_ascii=False, separators=(",", ":"), allow_nan=False
        ).replace("<", r"\u003c"),
    )
)
