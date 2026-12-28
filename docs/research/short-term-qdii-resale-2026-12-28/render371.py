"""Render eight accounts without remote dependencies."""

import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
BASE = HERE.parent / "short-term-qdii-inventory-2026-12-28"


def run():
    attr = json.loads((HERE / "attribution.json").read_text())
    audit = json.loads((HERE / "audit.json").read_text())
    data = []
    for path in [BASE, HERE]:
        results = json.loads((path / "results.json").read_text())
        for c, r in results.items():
            a = attr[c]
            assert a["matched"] == a["done"] and all(
                not v["open"] for v in r["cases"].values()
            )
            cases = {
                mode: {k: v[k] for k in ("wealth", "hold", "edge", "done")}
                for mode, v in r["cases"].items()
            }
            data.append(
                {
                    "code": c,
                    "name": r["name"],
                    "attr": a,
                    "cases": cases,
                    "shift": audit.get(c, {}).get("delay"),
                }
            )
    assert len(data) == 8 and sum(t["cases"]["main"]["edge"] > 0 for t in data) == 3
    raw = json.dumps(
        data, separators=(",", ":"), ensure_ascii=False, allow_nan=False
    ).replace("<", "\\u003c")
    (HERE / "viewer.html").write_text(
        (HERE / "viewer.tpl").read_text().replace("__DATA__", raw)
    )


if __name__ == "__main__":
    run()
