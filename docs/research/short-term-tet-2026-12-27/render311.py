"""Only frozen prices are sent to the report. The premium slider is a sensitivity check."""

import json
from pathlib import Path

HERE = Path(__file__).resolve().parent


def render():
    results = json.loads((HERE / "results.json").read_text())
    fund = json.loads((HERE / "audit.json").read_text())["fund"]
    for a, r in zip(fund, results["fund"]["rows"], strict=True):
        a["base"] = r["base"]["gross"]
        assert a["start"] == r["start"]
    annual = {
        k: [
            {
                "year": r["anchor"][:4],
                "net": r["net"],
                "gross": r["gross"],
                "double": r["double"],
                "delayed": r["delayed"],
                "cn": r["china"]["gross"],
                "other": r["net"] - r["holiday"]["net"],
            }
            for r in results[k]["rows"]
        ]
        for k in results
    }
    data = json.dumps({"fund": fund, "annual": annual}, allow_nan=False)
    (HERE / "viewer.html").write_text(
        (HERE / "viewer.tpl").read_text().replace("__DATA__", data)
    )


if __name__ == "__main__":
    render()
