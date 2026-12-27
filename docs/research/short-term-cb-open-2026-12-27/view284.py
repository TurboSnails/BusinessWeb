import json

from path284 import HERE, m


def main():
    results = m.read(HERE / "path.json")
    paths = {}
    for k, v in results.items():
        paths[k] = {
            side: [
                [round(z["yuan"], 2), z["sold"], z["blocked"]] for z in v[side]["grid"]
            ]
            for side in ["both", "sell"]
        }
        paths[k].update(
            {
                side: [
                    v[side]["first"],
                    round(v[side]["at"]["yuan"], 2),
                    v[side]["witness"],
                ]
                for side in ["miss", "skip"]
            }
        )
    bars = {
        scale: [
            [
                t[q]
                for q in (
                    "id",
                    "n",
                    "open",
                    "late",
                    "early",
                    "close",
                    "net",
                    "sale",
                    "buy",
                    "both",
                    "flag",
                    "both_status",
                )
            ]
            for t in data
            if t["status"] == "ok"
        ]
        for scale, data in m.read(HERE / "trades.json.gz").items()
    }
    text = (
        (HERE / "viewer.tpl")
        .read_text()
        .replace("DATAHERE", json.dumps([paths, bars], separators=(",", ":")))
    )
    (HERE / "viewer.html").write_text(text)


if __name__ == "__main__":
    main()
