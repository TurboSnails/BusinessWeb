"""Build the offline comparison of post-halt moves and investable returns."""

import json
from pathlib import Path

HERE = Path(__file__).resolve().parent


def render():
    results = json.loads((HERE / "results.json").read_text())["tests"]
    extra = json.loads((HERE / "audit.json").read_text())
    data = {}
    for k, v in results.items():
        data[k] = {
            s: v[s]
            for s in [
                "n",
                "matched",
                "dates",
                "net",
                "late",
                "gross",
                "holm",
                "win",
                "watch",
            ]
        }
        data[k].update({f: v[f]["mean"] for f in ("style", "industry", "tape")})
        row = extra["slices"][k]["all"]
        data[k].update({f: row[f] for f in ("move", "overnight", "missed")})
        for label, field in [("recent", "since2019"), ("omit", "excluding2015")]:
            data[k][label] = extra["slices"][k][field]["net"]
            data[k][label + "Days"] = extra["slices"][k][field]["days"]
        data[k]["peers"] = v["audit"]["peers"]["mean"]
        data[k].update({f: v["account"][f] for f in ("net_profit", "maxdd")})
    tpl = (HERE / "viewer.tpl").read_text()
    (HERE / "viewer.html").write_text(
        tpl.replace("__DATA__", json.dumps(data, separators=(",", ":")))
    )


if __name__ == "__main__":
    render()
