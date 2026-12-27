import gzip
import json

from run288 import ROOT


def build():
    with gzip.open(ROOT / "trades.json.gz") as f:
        books = json.load(f)
    data = {
        k: [
            [r["d"], r["sell"], r["gap"], r["gross"], r.get("base"), r["control"]]
            for r in v
        ]
        for k, v in books.items()
    }
    return (
        (ROOT / "viewer.tpl")
        .read_text()
        .replace("__DATA__", json.dumps(data, separators=(",", ":")))
    )


if __name__ == "__main__":
    (ROOT / "viewer.html").write_text(build())
