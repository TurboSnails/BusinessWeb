import json

import pandas as pd
from clock265 import HERE


def build():
    d = pd.read_csv(HERE / "panel.csv.gz")
    d = d[d.valid]
    payload = {}
    for m in "HS":
        keys = [m + t for t in ["10", "13", "14", "15"]]
        rows = []
        for _, r in d.iterrows():
            blocks = []
            for suf in ["", "_d5", "_d30", "_bad"]:
                rates = [
                    r[x + (suf if not (suf == "_bad" and x == m + "15") else "")]
                    for x in keys
                ]
                blocks.append(None if any(pd.isna(rates)) else list(map(int, rates)))
            rows.append([r.day, r.span, *blocks])
        payload[m] = rows
    source = (
        (HERE / "viewer.tpl")
        .read_text()
        .replace(
            "PAYLOAD265", json.dumps(payload, separators=(",", ":"), allow_nan=False)
        )
    )
    (HERE / "viewer.html").write_text(source)


if __name__ == "__main__":
    build()
