"""Package the cross-market comparison and the two largest overnight shocks per rule."""

import json

from closed298 import HERE, read


def render():
    result = json.loads((HERE / "results.json").read_text())
    data = {}
    for key, book in read(HERE / "trades.json.gz").items():
        x = result["tests"][key]
        item = {
            k: x[k]
            for k in [
                "matched",
                "trades",
                "net",
                "intra",
                "gross",
                "A",
                "B",
                "win",
                "account",
                "checks",
            ]
        }
        item["tail"] = [
            [r["day"], r["sell"], r["gross"], r["members"]]
            for r in sorted(book, key=lambda r: r["gross"])[:2]
        ]
        data[key] = item
    tpl = (HERE / "viewer.tpl").read_text()
    (HERE / "viewer.html").write_text(
        tpl.replace("__DATA__", json.dumps(data, separators=(",", ":")))
    )


if __name__ == "__main__":
    render()
