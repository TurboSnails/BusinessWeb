import json
from pathlib import Path

import pandas as pd

HERE = Path(__file__).resolve().parent


def render():
    z = pd.read_csv(
        HERE / "issues.csv", dtype={"code": str}, float_precision="round_trip"
    )
    data = json.loads((HERE / "results.json").read_text())
    columns = [
        "code",
        "name",
        "sub",
        "listing",
        "pay",
        "opening",
        "hands",
        "expected",
        "gain",
        "notice",
        "avgA",
        "A",
        "avgB",
        "B",
    ]
    payload = json.dumps(
        {
            "groups": data["groups"],
            "rows": json.loads(
                z[columns].to_json(
                    orient="records", force_ascii=False, double_precision=14
                )
            ),
        },
        ensure_ascii=False,
        allow_nan=False,
        separators=(",", ":"),
    ).replace("<", r"\u003c")
    return (HERE / "viewer.tpl").read_text().replace("__DATA__", payload)


if __name__ == "__main__":
    (HERE / "viewer.html").write_text(render())
