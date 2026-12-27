"""Build the offline comparison of notice-day moves and investable returns."""

import json
from pathlib import Path

HERE = Path(__file__).resolve().parent


def render():
    results = json.loads((HERE / "results.json").read_text())["tests"]
    extra = json.loads((HERE / "extra.json").read_text())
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
        data[k].update({f: v["audit"]["tape"][f] for f in ("ret", "overnight")})
        if k in ("D2", "R2"):
            data[k]["drop5"] = extra[k]["drop5"]["net"]
        data[k]["peers"] = v["audit"]["peers"]["mean"]
        data[k].update({f: v["account"][f] for f in ("net_profit", "maxdd")})
    tpl = (HERE / "viewer.tpl").read_text()
    (HERE / "viewer.html").write_text(
        tpl.replace("__DATA__", json.dumps(data, separators=(",", ":")))
    )


if __name__ == "__main__":
    render()
