"""Render only monthly end-of-trade equity and the preselected basket."""

import json

from audit279 import HERE, TICKERS, read

a = read(HERE / "reference.json.gz")
o = read(HERE / "windows.json.gz")
q = read(HERE / "audit.json")
snap = {}
for k, seq in a["events"].items():
    path = dict(a["paths"][k])
    key = k if k in o["events"] else ("Mtop" if k[0] == "P" else "Mlow")
    items = o["events"][key]
    snap[k] = [
        [round(path[o["dates"][r["end"]]], 2), round(event[2], 3)]
        for r, event in zip(items, seq, strict=True)
    ]
    assert abs(snap[k][-1][0] - q["accounts"][k]["end"]) < 0.01
dates = [
    [e["month"], o["dates"][e["start"]], o["dates"][e["end"]], o["dates"][w["end"]]]
    for e, w in zip(o["events"]["Mtop"], o["events"]["Mlow"], strict=True)
]
picks = {
    k: [",".join(TICKERS[i] for i in sorted(r["ids"])) for r in rows]
    for k, rows in o["events"].items()
}
(HERE / "viewer.html").write_text(
    (HERE / "viewer.tpl")
    .read_text()
    .replace("__DATA__", json.dumps([dates, picks, snap], separators=(",", ":")))
)
