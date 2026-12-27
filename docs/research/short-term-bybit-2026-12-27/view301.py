"""Compact two-venue and capacity comparisons."""

import json
from pathlib import Path

HERE = Path(__file__).resolve().parent


def render():
    results = json.loads((HERE / "results.json").read_text())
    capacity = json.loads((HERE / "capacity.json").read_text())
    data = {}
    for c, r in results.items():
        data[c] = {"groups": r["same"]["groups"], "periods": {}}
        for period in ("all", "since23", "since25"):
            a = {k: v[period]["net"] for k, v in r["accounts"].items()}
            a["capital"] = r["accounts"]["normal"][period]["after4"]
            a["cap"] = capacity[c][period]["net"]
            a["orders"] = capacity[c][period]["orders"]
            a["full"] = capacity[c][period]["completed"]
            a["slow"] = capacity[c][period]["extra"]
            data[c]["periods"][period] = a
    (HERE / "viewer.html").write_text(
        (HERE / "viewer.tpl")
        .read_text()
        .replace("__DATA__", json.dumps(data, separators=(",", ":")))
    )


if __name__ == "__main__":
    render()
