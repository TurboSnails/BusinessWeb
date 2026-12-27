"""Embed the eight accounts and their common expiry calendar."""

import json
from pathlib import Path

import pandas as pd

HERE = Path(__file__).resolve().parent


def render():
    p = pd.read_csv(HERE / "periods.csv.gz")
    tests = json.loads((HERE / "results.json").read_text())
    a = json.loads((HERE / "audit.json").read_text())
    dates = sorted(p.expiry.unique())
    data = {}
    for key, r in tests.items():
        g = p[p.rule == key]
        base = g[g["mode"] == "base"].set_index("expiry")
        rows = []
        for d in dates:
            if d not in base.index:
                rows.append(None)
                continue
            x = base.loc[d]
            modes = g[g.expiry == d].set_index("mode").pnl.to_dict()
            z = next(
                (v for v in a["seconds"] if v["rule"] == key and v["expiry"] == d), None
            )
            by_mode = {
                m: {"target": u.target, "qty": u.quantity, "forced": u.forced}
                for m, u in g[g.expiry == d].set_index("mode").iterrows()
            }
            rows.append(
                {"profit": modes, "signal": x.premium, "byMode": by_mode, "second": z}
            )
        data[key] = {
            "profit": r["profit"],
            "rows": rows,
            "n": r["n"],
            "filled": r["trades"],
            "net": r["net"],
        }
    raw = json.dumps(
        {"dates": dates, "rules": data}, allow_nan=False, separators=(",", ":")
    )
    (HERE / "viewer.html").write_text(
        (HERE / "viewer.tpl").read_text().replace("__DATA__", raw)
    )


if __name__ == "__main__":
    render()
