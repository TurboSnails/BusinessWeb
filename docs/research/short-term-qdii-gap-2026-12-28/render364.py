"""Build the self-contained audit chart from saved results."""

import gzip
import json

from warning364 import FUNDS, HERE

stats = json.loads((HERE / "results.json").read_text())["funds"]
audit = json.loads((HERE / "audit.json").read_text())
events = json.loads(gzip.decompress((HERE / "events.json.gz").read_bytes()))
data = {}
for n, (c, name) in enumerate(FUNDS.items()):
    s = stats[c]
    d = {"name": name, "order": n, "audit": audit[c]}
    for key, r in [("all", s), ("before", s["before"]), ("after", s["after"])]:
        d[key] = {
            k: r[k]
            for k in [
                "mean",
                "n",
                "wins",
                "cash",
                "free",
                "double",
                "other",
                "control",
                "diff",
            ]
        }
        assert max(abs(r[k]) for k in ["free", "double", "mean", "other"]) < 3
    d["events"] = [
        [r.get(k) for k in ["date", "entry", "exit", "buy", "sell", "gain", "late"]]
        for r in reversed(events[c])
        if r["warning"]
    ]
    assert all(row[5] != 0 or not row[2] for row in d["events"])
    data[c] = d
page = (HERE / "viewer.tpl").read_text()
(HERE / "viewer.html").write_text(
    page.replace(
        "__DATA__", json.dumps(data, separators=(",", ":")).replace("<", r"\u003c")
    )
)
