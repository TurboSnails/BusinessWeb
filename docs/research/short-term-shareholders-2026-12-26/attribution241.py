"""Post-result weighting diagnostics. Frequency counts are never trading features."""

import json

import numpy as np
import pandas as pd

from panel241 import HERE, read, save


def weight(x):
    x = x.dropna(subset=["difference"]).sort_values(["code", "period"])
    d = x.groupby("code").difference.agg(["mean", "size", "first"])
    parts = {}
    for name, a in d.groupby(
        pd.cut(d["size"], [0, 1, 5, np.inf], labels=["one", "two_five", "six_plus"]),
        observed=True,
    ):
        parts[name] = {
            "events": a["size"].sum(),
            "codes": len(a),
            "event_avg": np.average(a["mean"], weights=a["size"]),
            "stock_avg": a["mean"].mean(),
        }
    assert abs(np.average(d["mean"], weights=d["size"]) - x.difference.mean()) < 1e-12
    return {
        "parts": parts,
        "first": d["first"].mean(),
        "event": x.difference.mean(),
        "stock": d["mean"].mean(),
    }


if __name__ == "__main__":
    result = {k: weight(read("matches_" + k)) for k in "sb"}
    account = json.loads((HERE / "results.json").read_text())["tests"]["P"][
        "late_account"
    ]
    r = pd.Series(account["by_year"])
    total = (1 + r).prod()
    assert abs(total * 1e6 - account["nav"]) < 1e-6
    result["late_P"] = {"best": r.idxmax(), "without_best": total / (1 + r.max()) - 1}
    save("attribution.json", result)
