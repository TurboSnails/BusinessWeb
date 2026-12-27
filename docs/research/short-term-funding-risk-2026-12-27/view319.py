"""Serialise the individual trades for the annual comparison."""

import json

import pandas as pd
from source319 import COINS, ROOT


def data():
    o = pd.read_csv(ROOT / "orders.csv.gz")
    r = pd.read_csv(ROOT / "replay.csv")
    out = {}
    for c in COINS:
        part = o[o.coin == c]
        normal = part[part["mode"] == "normal"].set_index("date")
        df = normal[["pnl", "cost4"]].copy()
        for mode in ["delay", "double"]:
            x = part[part["mode"] == mode].set_index("date")
            assert x.index.equals(df.index)
            df[mode] = x.pnl
        stress = r[r.coin == c].set_index("date")
        assert stress.index.equals(df.index)
        df["cap"] = stress.pnl
        df["charged"] = stress.pnl - stress.cost4
        df["normal4"] = df.pnl - df.cost4
        out[c] = df.drop(columns="cost4").reset_index().to_dict(orient="records")
    return out


if __name__ == "__main__":
    blob = json.dumps(data(), separators=(",", ":"), allow_nan=False)
    (ROOT / "viewer.html").write_text(
        (ROOT / "viewer.tpl").read_text().replace("__BOOKS__", blob)
    )
