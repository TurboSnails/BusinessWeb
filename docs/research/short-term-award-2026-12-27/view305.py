"""Build the offline comparison of award-day moves and investable returns."""

import json
from pathlib import Path

HERE = Path(__file__).resolve().parent


def render():
    results = json.loads((HERE / "results.json").read_text())["tests"]
    extra = json.loads((HERE / "audit.json").read_text())
    attribution = json.loads((HERE / "attribution.json").read_text())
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
        data[k].update({f: row[f] for f in ("ret", "overnight", "missed")})
        for label, field in [("recent", "post"), ("early", "pre")]:
            data[k][label] = extra["slices"][k][field]["net"]
            data[k][label + "Days"] = extra["slices"][k][field]["days"]
        data[k]["drop10"] = extra["slices"][k]["drop10"]
        if k in ("GC", "GH"):
            a = attribution[k]
            data[k]["held"] = a["count"]["held"]
            data[k]["limit"] = a["count"].get("limit", 0)
            data[k]["kept"] = a["daily"]["kept"]
            data[k]["otherProfit"] = a["otherProfit"]
        data[k]["peers"] = v["audit"]["peers"]["mean"]
        data[k].update({f: v["account"][f] for f in ("net_profit", "maxdd")})
    tpl = (HERE / "viewer.tpl").read_text()
    (HERE / "viewer.html").write_text(
        tpl.replace("__DATA__", json.dumps(data, separators=(",", ":")))
    )


if __name__ == "__main__":
    render()
