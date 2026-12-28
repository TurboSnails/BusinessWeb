"""Render offline cash and performance comparisons in cents, without price data dependencies."""

import json

import pandas as pd
from fetch338 import HERE


def render():
    raw = pd.read_csv(HERE / "ledger.csv.gz")
    paths = pd.read_csv(HERE / "paths.csv")
    base = raw[raw["mode"] == "base"].merge(
        paths, on=["day", "rule"], validate="one_to_one"
    )
    out = {}
    for key, g in base.groupby("rule"):
        out[key] = {}
        for mode in [
            "base",
            "auction",
            "zero",
            "double",
            "flat",
            "commission",
            "blocked",
            "delay30",
            "delay5",
            "adverse",
            "all",
            "matched",
        ]:
            if mode in ["auction", "zero", "matched"]:
                a = g[g.match].copy() if mode == "matched" else g.copy()
                if mode != "matched":
                    a["net"] = a[mode]
                    a["etf"] = a.net + a.control - a.repo
            else:
                a = raw[(raw["mode"] == mode) & (raw.rule == key)]
            assert a.day.is_monotonic_increasing and a.day.is_unique
            out[key][mode] = {
                "first": a.day.iloc[0],
                "last": a.day.iloc[-1],
                "n": len(a),
                "count": int(a.bought.sum()),
                "control": int(a.control.sum()),
                "fund": int(a.etf.sum()),
                "interest": int(a.repo.sum()),
                "path": a.net.cumsum().astype(int).tolist(),
                "years": [
                    [
                        y,
                        len(w),
                        int(w.bought.sum()),
                        int(w.net.sum()),
                        int(w.etf.sum()),
                        int((w.repo - w.control).sum()),
                    ]
                    for y, w in a.groupby(a.day.str[:4])
                ],
            }
    (HERE / "viewer.html").write_text(
        (HERE / "viewer.tpl")
        .read_text()
        .replace("__DATA__", json.dumps(out, separators=(",", ":")))
    )


if __name__ == "__main__":
    render()
