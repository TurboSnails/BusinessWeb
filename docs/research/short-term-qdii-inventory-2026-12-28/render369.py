"""Render audited account marks into a self-contained viewer."""

import csv
import json

from inventory369 import HERE, SCENARIOS, simulate


def run():
    with (HERE / "daily.csv").open() as f:
        daily = list(csv.DictReader(f))
    results = json.loads((HERE / "results.json").read_text())
    payload = {"funds": {}}
    for code, r in results.items():
        rows = [
            {
                k: (v if k == "day" else int(v))
                for k, v in row.items()
                if k in ("day", "close", "warning", "sell", "buy", "blocked")
            }
            for row in daily
            if row["code"] == code
        ]
        dates = [row["day"] for row in rows]
        assert dates == payload.setdefault("days", dates)
        fund = {"cases": {}}
        for key, args in SCENARIOS.items():
            a, _, h, _ = simulate(rows, **args)
            assert a == r["cases"][key] and not a["open"]
            fund["hold"] = [round(v["hold"], 5) for v in h]
            fund["cases"][key] = {
                **{k: a[k] for k in ("done", "less", "late", "edge", "dd", "holdDD")},
                "values": [round(v["wealth"], 5) for v in h],
            }
        payload["funds"][code] = fund
    data = json.dumps(payload, separators=(",", ":"), allow_nan=False).replace(
        "<", "\\u003c"
    )
    (HERE / "viewer.html").write_text(
        (HERE / "viewer.tpl").read_text().replace("__DATA__", data)
    )


if __name__ == "__main__":
    run()
