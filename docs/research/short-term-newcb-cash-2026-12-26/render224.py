"""Generate the offline cash comparison and per-trade browser."""

import json

import pandas as pd

from cash224 import ROOT


def render():
    f = pd.read_csv(ROOT / "ledger.csv.gz").query("scenario=='base'")
    f = f[f.day < "2026-11-26"]
    rows = {}
    for k, g in f.groupby("rule"):
        rows[k] = g[
            [
                "day",
                "cap",
                "buy",
                "sale",
                "holding",
                "span",
                "pay",
                "reference",
                "skip",
                "delta",
                "exit_day",
            ]
        ].values.tolist()
    b = pd.read_csv(ROOT / "balances.csv.gz")
    groups = {}
    for key, z in b.groupby("book"):
        a = z.groupby(z.day.str[:4])[["interest", "low", "pure"]].sum().round(2)
        groups[key.split("_")[1]] = a.reset_index().values.tolist()
    payload = json.dumps(
        {"rows": rows, "groups": groups}, allow_nan=False, separators=(",", ":")
    )
    (ROOT / "viewer.html").write_text(
        (ROOT / "viewer.template").read_text().replace("__DATA__", payload)
    )


if __name__ == "__main__":
    render()
