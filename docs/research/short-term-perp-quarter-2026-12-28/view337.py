"""Embed all orders and precomputed results for offline inspection."""

import csv
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent


def main():
    d = json.loads((HERE / "results.json").read_text())
    with (HERE / "capacity.csv").open() as f:
        rows = list(csv.DictReader(f))
    for key, q in d.items():
        q["trades"] = [
            {
                k: float(v) if k not in ["day", "exit"] else v
                for k, v in r.items()
                if k != "rule"
            }
            for r in rows
            if r["rule"] == key
        ]
        assert len(q["trades"]) == q["accounts"]["normal"]["n"]
    (HERE / "viewer.html").write_text(
        (HERE / "viewer.tpl")
        .read_text()
        .replace("__DATA__", json.dumps(d, separators=(",", ":"), allow_nan=False))
    )


if __name__ == "__main__":
    main()
