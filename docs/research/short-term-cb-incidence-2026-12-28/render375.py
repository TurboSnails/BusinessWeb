import json
from pathlib import Path

root = Path(__file__).resolve().parent


def payload(file):
    obj = json.loads((root / file).read_text())
    return obj["years"] | {"overall": obj["overall"]}


data = {"series": payload("results.json"), "bounds": payload("bounds.json")}
for case in data["bounds"].values():
    for v in (case[k] for k in ("reserve", "cost", "discount")):
        for key, scale in [("net", 1), ("loss", 100)]:
            lo, hi = v[key]
            assert round(scale * lo, 2) == round(scale * hi, 2)
        assert max(map(abs, v["net"])) < 30
t = (root / "viewer.tpl").read_text()
assert t.count("__DATA__") == 1
(root / "viewer.html").write_text(
    t.replace("__DATA__", json.dumps(data, allow_nan=False, separators=(",", ":")))
)
