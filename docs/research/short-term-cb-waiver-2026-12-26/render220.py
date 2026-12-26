"""Create a self-contained cash and matched-event attribution view."""

import json
from pathlib import Path

HERE = Path(__file__).resolve().parent


def view():
    data = json.loads((HERE / "results.json").read_text())
    out = {}
    for year in ["all", *data["yearly"]]:
        event = data["groups"]["complete"] if year == "all" else data["yearly"][year]
        cash = data["cash"][year]
        out[year] = [
            [
                event["n"],
                event["days"],
                event["first"],
                event["parity"],
                event["rerating"],
                event["lastgap"],
                event["T_fee"],
                event["excess"],
            ],
            [
                cash["n"],
                0,
                cash["first"],
                cash["parity"],
                cash["rerating"],
                cash["lastgap"],
                cash["fee"],
                cash["pnl"],
            ],
        ]
    for row in out.values():
        for values in row:
            assert abs(sum(values[2:7]) - values[-1]) < 1e-6
    return (
        (HERE / "viewer.template")
        .read_text()
        .replace("DATA_HERE", json.dumps(out, allow_nan=False))
    )


if __name__ == "__main__":
    (HERE / "viewer.html").write_text(view())
