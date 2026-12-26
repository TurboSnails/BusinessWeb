import json
from pathlib import Path

p = Path(__file__).resolve().parent
src = json.loads((p / "results.json").read_text())
data = {
    k: [
        {
            "year": row["year"],
            "net": row["net"],
            "A": row["A"],
            "B": row["B"],
            "legs": row["windows"]["cny"]["legs"],
        }
        for row in r["rows"]
    ]
    for k, r in src["runs"].items()
}
data["lost"] = json.loads((p / "audit.json").read_text())["cash"]["calendar"]
(p / "viewer.html").write_text(
    (p / "viewer.tpl")
    .read_text()
    .replace("__DATA__", json.dumps(data, separators=(",", ":")))
)
