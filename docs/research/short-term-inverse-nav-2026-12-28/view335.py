"""Reconstruct local +/-30 minute windows around each account's marked peak and trough."""

import json

import pandas as pd
from final335 import changes, corrected
from nav335 import HERE, book, funding, paths


def render():
    results = json.loads((HERE / "final.json").read_text())
    a = changes()
    rows = paths()
    pay = funding()
    data = {}
    for c, b in results.items():
        d = corrected(c, a)
        for k, v in b.items():
            for period in ["all", "late"]:
                section = v[period]
                out = {
                    "n": section["n"],
                    "worst": section["worst"],
                    "unhedged": section["unhedged"],
                    "stats": {
                        key: val["drawdown"] for key, val in section["draws"].items()
                    },
                }
                mark = section["draws"]["mark"]
                out.update(recovered=mark["recovered"], missing=mark["missing"])
                for key in ["peak", "trough"]:
                    point = mark[key]
                    i = point["order"]
                    position = v["trades"][i]
                    ledger = book(c, rows[k][c][i], d, pay, position["initial"])
                    moment = pd.Timestamp(point["time"])
                    assert abs(ledger.loc[moment, "mark"] - point["mark"]) < 1e-7
                    ts = pd.date_range(
                        moment - pd.offsets.Minute(30), periods=61, freq="min"
                    )
                    path = ledger.mark.reindex(ts)
                    out[key] = {
                        "time": point["time"],
                        "value": point["mark"],
                        "spot": point["spot"],
                        "price": point["reference"],
                        "phase": point["phase"],
                        "path": [round(n, 4) if pd.notna(n) else None for n in path],
                    }
                data[c + k + period] = out
    return (
        (HERE / "viewer.tpl")
        .read_text()
        .replace("__DATA__", json.dumps(data, separators=(",", ":"), allow_nan=False))
    )


if __name__ == "__main__":
    (HERE / "viewer.html").write_text(render())
