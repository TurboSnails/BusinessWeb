import json

from panel286 import HERE, read


def main():
    a = read("audit.json")
    t = read("trades.json.gz")
    out = {}
    for k, rows in t["events"].items():
        out[k] = []
        for x, z in zip(rows, a[k]["legs"], strict=True):
            assert x["release"] == z["day"]
            out[k].append(
                [
                    z["day"],
                    x["ym"],
                    x["B"],
                    x["E"],
                    x["K"],
                    *z["px"],
                    z["pnl"],
                    round(z["bp"], 2),
                    [
                        round(t["others"][i]["main"]["gross"] * 10000, 2)
                        for i in x["controls"]
                    ],
                    z["anomaly"],
                ]
            )
    payload = json.dumps(out, separators=(",", ":"))
    (HERE / "viewer.html").write_text(
        (HERE / "viewer.tpl").read_text().replace("DATAHERE", payload)
    )


if __name__ == "__main__":
    main()
