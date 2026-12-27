import json

from extract285 import HERE, read


def main():
    data = {
        k: [
            [
                x["id"],
                x["day"],
                x["expiry"],
                x["K"],
                x["op"],
                x["fs"],
                x["main"]["credit"],
                x["main"]["paid"],
                x["main"]["fee"],
            ]
            for x in t
        ]
        for k, t in read("trades.json.gz").items()
    }
    (HERE / "viewer.html").write_text(
        (HERE / "viewer.tpl")
        .read_text()
        .replace("DATAHERE", json.dumps(data, separators=(",", ":")))
    )


if __name__ == "__main__":
    main()
