"""Build self-contained, offline multi-scenario order viewer."""

import json
from pathlib import Path

ROOT = Path(__file__).parent


def extract(prefix):
    src = json.loads((ROOT / (prefix + "results.json")).read_text())
    fields = [
        "date",
        "mode",
        "size",
        "plan",
        "unclosed",
        "closeLast",
        "ratio",
        "after",
        "net",
    ]
    return {
        c: {
            "stats": stats,
            "orders": [
                {k: r[k] for k in fields} for r in src["orders"] if r["coin"] == c
            ],
        }
        for c, stats in src["summary"].items()
    }


def main():
    data = [extract(""), extract("raw-")]
    tmpl = (ROOT / "viewer.tpl").read_text()
    assert tmpl.count("__DATA__") == 1
    (ROOT / "viewer.html").write_text(
        tmpl.replace(
            "__DATA__", json.dumps(data, separators=(",", ":"), allow_nan=False)
        )
    )


if __name__ == "__main__":
    main()
