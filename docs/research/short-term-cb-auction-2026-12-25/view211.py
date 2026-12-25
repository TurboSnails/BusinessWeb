"""Generate an offline Chinese execution breakdown."""

import json

import pandas as pd

from fetch211 import HERE, read


def main():
    cols = [
        "entry",
        "code",
        "leg",
        "qty",
        "pnl",
        "buy_check",
        "sell_check",
        "status",
        "open_buy",
        "later_buy",
        "cap",
        "buy_share",
        "sell_share",
        "both",
        "allowed",
    ]
    t = pd.read_csv(HERE / "targets.csv", dtype={"code": str})
    data = read(HERE / "results.json")
    for k in data:
        data[k]["rows"] = json.loads(
            t[t.scale == int(k)][cols].to_json(orient="records", double_precision=8)
        )
    (HERE / "viewer.html").write_text(
        (HERE / "template.html")
        .read_text()
        .replace(
            "INSERT_HERE",
            json.dumps(
                data, ensure_ascii=False, allow_nan=False, separators=(",", ":")
            ),
        )
    )


if __name__ == "__main__":
    main()
