"""Offline public evidence index. No external requests unless an issuer link is followed."""

import json
import re

from attribution240 import read
from run240 import HERE, safe


def build():
    a = read("selection")
    x = read("events")
    z = a.merge(
        x[["id", "net", "gross", "gap", "p2", "ret10"]],
        on="id",
        how="left",
        validate="1:1",
    )
    z = z.merge(read("eligibility")[["id", "reason"]], on="id", validate="1:1")
    assert all(
        re.fullmatch("finalpage/[0-9-]+/[0-9]+[.]PDF", p, re.IGNORECASE) for p in z.path
    )
    rows = {r["id"]: r for r in z.to_dict("records")}
    b = json.loads((HERE / "bars.json").read_text())
    for w in b:
        w["pdf"] = "1201765351" if w["code"] == "300192" else w["id"]
    return safe({"docs": rows, "cases": b})


if __name__ == "__main__":
    d = json.dumps(
        build(), ensure_ascii=False, allow_nan=False, separators=(",", ":")
    ).replace("<", r"\u003c")
    (HERE / "viewer.html").write_text(
        (HERE / "viewer.template").read_text().replace("__DATA__", d)
    )
