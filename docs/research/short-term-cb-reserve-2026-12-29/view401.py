"""Generate the standalone chart from the published simulations."""

import json
from pathlib import Path

root = Path(__file__).resolve().parent
r = json.loads((root / "results.json").read_text())
data = {}
assert r["metadata"]["paths"] == 500000
for year, o in [("full", r["full"]), *r["annual"].items()]:
    data[year] = {"issues": o["issues"], "payDays": o["payDays"]}
    for k in ["principal", "open", "stress"]:
        rows = o[k]["limits"]
        assert [x["limit"] for x in rows] == [1000, 2000, 3000, 4000, 5000]
        for base, x in zip(o["principal"]["limits"], rows):
            assert abs(x["risk"] - (base["risk"] - x["avoided"] + x["new"])) < 1e-10
        data[year][k] = rows
(root / "viewer.html").write_text(
    (root / "viewer.tpl")
    .read_text()
    .replace("__DATA__", json.dumps(data, separators=(",", ":")))
)
