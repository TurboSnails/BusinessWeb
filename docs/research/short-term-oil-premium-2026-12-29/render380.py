"""Serialize common dates and daily marked account balances, in whole yuan."""

import json

from audit380 import HERE, read

if __name__ == "__main__":
    daily = read(HERE, "daily")
    limits = read(HERE, "capacity")
    audit = json.loads((HERE / "audit.json").read_text())
    stats = json.loads((HERE / "results.json").read_text())
    dates = [v["day"] for v in daily["501018"]]
    data = {"dates": dates}
    for c, rows in daily.items():
        assert [r["day"] for r in rows] == dates
        f = stats[c]
        data[c] = {
            "audit": audit[c],
            "a": f["A"]["high"],
            "after": f["A"]["after"]["high"]["gain"],
            "late": f["B"]["late"],
            "p": f["B"]["holm"],
            "hold": [round(x["hold"]) for x in rows],
            "raw": [round(x["value"]) for x in rows],
            **{cap: [round(r[0]) for r in v["curve"]] for cap, v in limits[c].items()},
        }
    (HERE / "viewer.html").write_text(
        (HERE / "viewer.tpl")
        .read_text()
        .replace("__DATA__", json.dumps(data, separators=(",", ":"), allow_nan=False))
    )
