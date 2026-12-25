"""Pack local records for an offline, responsive comparison."""

import json
from pathlib import Path

import pandas as pd

HERE = Path(__file__).resolve().parent


def render():
    data = json.loads((HERE / "results.json").read_text())
    daily = pd.read_csv(HERE / "daily.csv.gz")
    windows = pd.read_csv(HERE / "windows.csv")
    orders = pd.read_csv(HERE / "conflicts.csv", dtype={"code": str})
    for c, z in data.items():
        d = daily[daily.scenario == c].pivot(
            index="date", columns="book", values="equity"
        )
        z["path"] = (d[["MR", "M", "R"]] / 10000).round(4).to_numpy().tolist()
        z["windows"] = windows[windows.scenario == c][
            ["start", "end", "gain", "dd"]
        ].values.tolist()
        a = orders[orders.scenario == c].copy()
        a["action"] = a.pool.isna().map({True: "错过", False: "新增"})
        z["items"] = a[["entry", "leg", "code", "action", "effect"]].values.tolist()
    data["dates"] = list(d.index)
    (HERE / "viewer.html").write_text(
        (HERE / "template.html")
        .read_text()
        .replace(
            "__DATA__",
            json.dumps(
                data, ensure_ascii=False, separators=(",", ":"), allow_nan=False
            ),
        )
    )


if __name__ == "__main__":
    render()
