"""Pack the audited equal-date and cash-book results into a standalone chart."""

import json
from pathlib import Path

HERE = Path(__file__).resolve().parent


def build():
    results = json.loads((HERE / "results.json").read_text())["results"]
    check = json.loads((HERE / "audit.json").read_text())["checks"]
    data = {}
    for k, r in results.items():
        assert check[k]["matched"] == r["n"]
        assert abs(check[k]["accountProfit"] - r["account"]["profit"]) < 0.01
        d = {key: r[key] for key in ["net", "gross", "n", "days", "holm", "double"]}
        d["edge"] = [r[key]["mean"] for key in ("style", "industry", "tape")]
        d["years"] = {y: v["net"] for y, v in r["annual"].items()}
        d["profit"] = [r[key]["profit"] for key in ("account", "delay", "doubleSlip")]
        d["dd"] = r["account"]["maxDD"]
        d["exposure"] = r["account"]["exposure"]
        data[k] = d
    sensitivity = json.loads((HERE / "check.json").read_text())
    data["HF"]["cuts"] = [sensitivity[k] for k in ("skip1", "skip3")]
    tpl = (HERE / "viewer.tpl").read_text()
    (HERE / "viewer.html").write_text(
        tpl.replace("__DATA__", json.dumps(data, allow_nan=False))
    )


if __name__ == "__main__":
    build()
