"""The 2026 bound does not stand in for a five-minute observation."""

import json
from pathlib import Path

P = Path(__file__).resolve().parent
z = json.loads((P / "results.json").read_text())
s = json.loads((P / "stress.json").read_text())
a = []
for i, r in enumerate(z["rows"]):
    v = r["cny"]
    q = {mode: k["net"] for mode, k in v["runs"].items()}
    q.update({"edge" + k: u["rows"][i]["low"]["net"] for k, u in s.items()})
    a.append(
        {
            "year": r["year"],
            "verified": int(v["strict"]) + int(v["full"]),
            "p": q,
            "days": v["keys"],
            "min": v.get("minimum"),
        }
    )
(P / "viewer.html").write_text(
    (P / "viewer.tpl").read_text().replace("__DATA__", json.dumps(a, allow_nan=False))
)
