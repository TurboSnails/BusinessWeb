"""Render the conditional loss and unconditional bill distributions offline."""

import json
from pathlib import Path

root = Path(__file__).resolve().parent
raw = json.loads((root / "results.json").read_text())
data = {k: raw[k] for k in ("K", "C")}
for board in data.values():
    for d in board.values():
        assert [v["limit"] for v in d["bills"]] == [10000, 50000, 100000]
        for m in d["modes"].values():
            assert abs(sum(v["prob"] for v in m["groups"]) - 1) < 1e-9
            assert abs(m["single"]["loss"] - m["groups"][1]["loss"]) < 1e-9
(root / "viewer.html").write_text(
    (root / "viewer.tpl")
    .read_text()
    .replace("__DATA__", json.dumps(data, separators=(",", ":"), allow_nan=False))
)
