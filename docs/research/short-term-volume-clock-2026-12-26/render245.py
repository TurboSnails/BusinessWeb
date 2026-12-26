"""Compile the signal-day volume and price chart with no remote dependencies."""

import json

import pandas as pd

from volume245 import CLOCK, HERE, PREV, archive, parse, valid


def main():
    rows = pd.read_csv(HERE / "signals.csv.gz", dtype={"code": str}).set_index(
        ["code", "day"]
    )
    entries = pd.read_csv(
        PREV / "events.csv.gz",
        usecols=["code", "day", "book", "O_main"],
        dtype={"code": str},
    )
    result = {}
    for code, day, _, raw in sorted(archive(), key=lambda x: (x[1], x[0])):
        bars = parse(raw, day)
        r = rows.loc[code, day]
        result[code + day] = {
            "s": [int(r.A), int(r.B)],
            "ok": bool(r.valid),
            "bars": [[*bars[t][:4], int(bars[t][4]), valid(bars[t])] for t in CLOCK],
        }
    data = {"events": entries.values.tolist(), "candles": result, "clock": CLOCK}
    assert list(entries.columns) == ["code", "day", "book", "O_main"]
    (HERE / "viewer.html").write_text(
        (HERE / "viewer.template")
        .read_text()
        .replace("__DATA__", json.dumps(data, separators=(",", ":"), allow_nan=False))
    )


if __name__ == "__main__":
    main()
