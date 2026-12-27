"""Generate a self-contained comparison with yearly and concentration diagnostics."""

import json
from pathlib import Path

HERE = Path(__file__).resolve().parent


def build():
    stats = json.loads((HERE / "results.json").read_text())
    audit = json.loads((HERE / "audit.json").read_text())["rules"]
    data = {}
    for tag, r in stats.items():
        data[tag] = {
            k: r[k]
            for k in [
                "n",
                "net",
                "gross",
                "equal",
                "median",
                "positive",
                "double",
                "delay",
            ]
        }
        data[tag].update(
            A=r["A"]["mean"],
            B=r["B"]["mean"],
            drop=r["drop"]["delta"],
            after=r["account"]["after"],
            accepted=r["account"]["n"],
            remaining=audit[tag]["remaining"],
            years=audit[tag]["years"],
        )
    template = (HERE / "viewer.tpl").read_text()
    (HERE / "viewer.html").write_text(
        template.replace(
            "__DATA__", json.dumps(data, allow_nan=False, separators=(",", ":"))
        )
    )


if __name__ == "__main__":
    build()
