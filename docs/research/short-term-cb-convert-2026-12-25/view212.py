"""Small offline view of discount, parity and tradable bond returns."""

import json

import pandas as pd

from events212 import HERE, read


def main():
    df = pd.read_csv(HERE / "discounts.csv", dtype={"code": str})
    keys = [
        "code",
        "entry",
        "stage",
        "premium",
        "prem_buy",
        "prem_exit",
        "conversion",
        "net",
        "narrowed",
    ]
    data = json.loads(df[keys].to_json(orient="records"))
    summary = read(HERE / "results.json")
    (HERE / "viewer.html").write_text(
        (HERE / "template.html")
        .read_text()
        .replace(
            "INSERTDATA",
            json.dumps([data, summary], separators=(",", ":"), allow_nan=False),
        )
    )


if __name__ == "__main__":
    main()
