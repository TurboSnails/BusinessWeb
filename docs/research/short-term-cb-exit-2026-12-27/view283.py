import json

from exit283 import HERE, m

rows = {
    k: [
        [
            y["month"],
            *[
                round(sum(x["pnl"] for x in y[t]), 4)
                for t in ["trades", "double", "late"]
            ],
            [
                [
                    x["day"],
                    x["code"],
                    x["n"],
                    x["sell"],
                    x["close"],
                    x["mark"],
                    x["price"],
                    round(x["pnl"], 2),
                    x["action"] == "rebuy",
                ]
                for x in y["trades"]
            ],
        ]
        for y in z
    ]
    for k, z in m.read(HERE / "events.json.gz").items()
}
(HERE / "viewer.html").write_text(
    (HERE / "viewer.tpl")
    .read_text()
    .replace("DATAHERE", json.dumps(rows, separators=(",", ":")))
)
