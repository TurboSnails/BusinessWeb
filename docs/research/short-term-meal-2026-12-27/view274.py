import json

from source274 import ROOT, read

basic = json.loads((ROOT / "results.json").read_text())["rules"]
audit = json.loads((ROOT / "audit.json").read_text())
rows = read(ROOT / "trades.json.gz")["rows"]
db = {}
for k, z in basic.items():
    data = [
        [r["d"], r["us"][0], r["sm"], r["s"], r["prev"], r["o"], r["c"], r["v"]]
        for r in rows
        if r["key"] == k
    ]
    db[k] = [
        z["scenarios"]["base"]["net"],
        audit["rules"][k]["scenarios"]["base"]["net"],
        z["gap"],
        z["intraday"],
        data,
    ]
(ROOT / "viewer.html").write_text(
    (ROOT / "viewer.tpl")
    .read_text()
    .replace("__DB__", json.dumps(db, separators=(",", ":")))
)
