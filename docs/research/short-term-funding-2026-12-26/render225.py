"""Self-contained monthly cash attribution and changed order report."""

import json

import pandas as pd

from events225 import HERE


def render():
    accounts = json.loads((HERE / "accounts.json").read_text())
    parts = pd.read_csv(HERE / "parts.csv")
    changes = pd.read_csv(HERE / "changes.csv", dtype={"code": str})
    doc = {}
    for name, t in parts.groupby("book"):
        key = name.split("_")[1]
        rows = changes[changes.book == name]
        orders = rows[
            ["entry", "leg", "code", "status_base", "status_fund", "delta"]
        ].to_dict("records")
        doc[key] = {
            "months": t.drop(columns="book").to_dict("records"),
            "orders": orders,
            "solo": accounts["solo"][key]["base"]["delta"],
        }
    (HERE / "viewer.html").write_text(
        (HERE / "viewer.template")
        .read_text()
        .replace("__PAYLOAD__", json.dumps(doc, separators=(",", ":"), allow_nan=False))
    )


if __name__ == "__main__":
    render()
