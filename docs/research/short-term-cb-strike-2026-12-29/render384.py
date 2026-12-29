"""Build the interactive file directly from the audited per-issue records."""

import json
from pathlib import Path

import pandas as pd

HERE = Path(__file__).resolve().parent


def render():
    z = pd.read_csv(
        HERE / "issues.csv", dtype={"code": str}, float_precision="round_trip"
    )
    r = json.loads((HERE / "results.json").read_text())
    audit = json.loads((HERE / "audit.json").read_text())
    assert audit["verified"] == len(z)
    columns = [
        "code",
        "name",
        "prev",
        "sub",
        "listing",
        "close",
        "strike",
        "parity",
        "opening",
        "hands",
        "expected",
        "gain",
        "notice",
        "url",
        "A",
        "B",
    ]
    tests = {
        k: {
            name: value
            for name, value in row.items()
            if name not in ["benchmark", "cash"]
        }
        for k, row in r["tests"].items()
    }
    payload = json.dumps(
        {
            "tests": tests,
            "funds": audit["funds"],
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
