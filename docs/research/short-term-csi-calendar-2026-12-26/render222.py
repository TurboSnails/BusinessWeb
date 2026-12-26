"""Build the interactive calendar from batch returns; no network calls."""

import json

import pandas as pd

from sources222 import HERE


def render():
    x = pd.read_csv(HERE / "windows.csv", dtype={"code": str})
    t = pd.read_csv(HERE / "legs.csv.gz", dtype={"code": str})
    inputs = json.loads((HERE / "inputs.json").read_text())
    refs = {r["id"]: r["url"] for r in inputs["announcements"]}
    rows = []
    for a in x.itertuples():
        v = t[(t.code == a.code) & (t.announced == a.announced) & (t["shift"] == 0)]
        assert len(v) == 5
        prices = {r.label: [r.entry, r.exit, r.gross] for r in v.itertuples()}
        rows.append(
            {
                "code": a.code,
                "url": refs[a.notice],
                "entry": a.entry,
                "exit": a.exit,
                "announced": a.announced,
                "net": a.net,
                "A": a.A,
                "B": a.B,
                "detail": prices,
                "period": a.period,
            }
        )
    return (
        (HERE / "viewer.template")
        .read_text()
        .replace("DATA_HERE", json.dumps(rows, allow_nan=False, separators=(",", ":")))
    )


if __name__ == "__main__":
    (HERE / "viewer.html").write_text(render())
