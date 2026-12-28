"""Pack curves on a shared date axis. Results retain full precision."""

import json
from pathlib import Path

HERE = Path(__file__).resolve().parent


def pack(s):
    dates = [r["start"] for r in s["funds"]["513520"]["stress"]["1"]["curve"]]
    data = {"dates": dates}
    for c, v in s["funds"].items():
        data[c] = {
            "n": v["test"]["high"]["n"],
            "gain": v["test"]["high"]["gain"],
            "peers": v["peers"],
            "hold": sum(x["vsHold"] > 0 for x in v["timing"]),
            "notice": sum(x["rule"] > x["notice"] for x in v["test"]["phases"]),
        }
        for w, r in v["stress"].items():
            curve = []
            for i, row in enumerate(r["curve"]):
                assert row["start"] == dates[i] and row["end"] == dates[i + int(w) - 1]
                curve.append(
                    [row["n"], *[round(row[k], 6) for k in ["gain", "free", "diff"]]]
                )
            data[c][w] = {
                "curve": curve,
                "minimum": dates.index(r["minima"]["gain"]["start"]),
                "wins": sum(x["rule"] > x["base"] for x in r["phases"]),
            }
    return data


if __name__ == "__main__":
    source = json.loads((HERE / "results.json").read_text())
    (HERE / "viewer.html").write_text(
        (HERE / "viewer.tpl")
        .read_text()
        .replace(
            "__DATA__", json.dumps(pack(source), separators=(",", ":"), allow_nan=False)
        )
    )
