"""Offline report of late-minus-early timing and the matched peer comparison."""

import json
from pathlib import Path

HERE = Path(__file__).resolve().parent


def build():
    main = json.loads((HERE / "results.json").read_text())
    contrast = json.loads((HERE / "audit.json").read_text())["contrast"]
    assert abs(main["timing"]["mean"] + contrast["net"]["diff"]) < 1e-9
    tests = {}
    for k, r in main["tests"].items():
        tests[k] = [
            r["dates"],
            r["net"],
            r["industry"]["mean"],
            r["audit"]["peers"]["mean"],
            r["account"]["net_profit"],
        ]
    data = {
        "tests": tests,
        "contrast": {k: contrast[k] for k in ("net", "industry", "peerDelta")},
    }
    tpl = (HERE / "viewer.tpl").read_text()
    (HERE / "viewer.html").write_text(
        tpl.replace("__DATA__", json.dumps(data, allow_nan=False))
    )


if __name__ == "__main__":
    build()
