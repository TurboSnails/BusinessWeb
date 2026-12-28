"""Build the local comparison chart without external runtime dependencies."""

import gzip
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
data = {}
s = json.loads((HERE / "results.json").read_text())["groups"]
a = json.loads((HERE / "audit.json").read_text())
for name, rows in json.loads(
    gzip.decompress((HERE / "events.json.gz").read_bytes())
).items():
    r = s[name]
    v = a[name]
    acct = r["account"]
    plans = {
        p["date"]: (i + 1, p["assets"][0] - p["assets"][1])
        for i, p in enumerate(acct["paths"])
    }
    events = []
    for row in rows:
        e = {
            k: row[k]
            for k in ("date", "pick", "warn", "default", "choice", "liquid", "diff")
        }
        e["held"] = e["date"] not in plans
        if not e["held"]:
            e["plan"], e["cash"] = plans[e["date"]]
        events.append(e)
    data[name] = {
        "paths": [p["assets"] for p in acct["paths"]],
        "codes": list(r["directions"]),
        "switches": acct["changes"],
        "groups": [
            ["全部分歧", r["n"], r["diff"]],
            ["账户接单", v["plans"], v["active"]],
            ["持仓跳过", v["missed"], v["missedMean"]],
        ],
        "events": events,
    }
(HERE / "viewer.html").write_text(
    (HERE / "viewer.tpl")
    .read_text()
    .replace(
        "__DATA__",
        json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace(
            "<", r"\u003c"
        ),
    )
)
