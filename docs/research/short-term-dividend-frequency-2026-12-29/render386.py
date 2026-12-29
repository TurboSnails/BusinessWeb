"""Keep the chart offline and limited to aggregate results."""

import json
from pathlib import Path

import pandas as pd

HERE = Path(__file__).resolve().parent


def render():
    data = json.loads((HERE / "results.json").read_text())["tests"]
    phases = pd.read_csv(HERE / "phases.csv.gz")
    for key, r in data.items():
        g = phases[phases.rule == key]
        for year, section in [("all", r), *r["annual"].items()]:
            x = g if year == "all" else g[g.year == int(year)]
            a = x.groupby("phase")[["chance", "net", "tax"]].mean()
            assert a.shape == (20, 3)
            section["starts"] = a.round(8).values.tolist()
    html = (
        (HERE / "viewer.tpl")
        .read_text()
        .replace("__DATA__", json.dumps(data, separators=(",", ":"), allow_nan=False))
    )
    (HERE / "viewer.html").write_text(html)


if __name__ == "__main__":
    render()
