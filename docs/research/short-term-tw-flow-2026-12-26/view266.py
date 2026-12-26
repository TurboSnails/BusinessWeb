import json

import pandas as pd
from flow266 import ROOT


def main():
    cases = json.loads((ROOT / "examples.json").read_text())
    quotes = pd.read_csv(ROOT / "panel.csv.gz")
    data = []
    for _, date, buy, sell in cases:
        pair = []
        for s in (buy, sell):
            frame = quotes[(quotes.code == s) & (quotes.date <= date)].tail(11)
            assert len(frame) == 11
            rows = (
                frame[["date", "o", "h", "l", "c", "vol", "F", "T", "D"]]
                .to_numpy()
                .tolist()
            )
            rows[0][6:] = [0, 0, 0]
            pair.append([s, rows])
        data.append(pair)
    content = (
        (ROOT / "viewer.tpl")
        .read_text()
        .replace("__INPUT__", json.dumps(data, separators=(",", ":"), allow_nan=False))
    )
    (ROOT / "viewer.html").write_text(content)


if __name__ == "__main__":
    main()
