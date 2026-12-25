"""Offline chart of matched new-bond comparisons. No recomputation of trades."""

import json

from parity208 import HERE, read
from stats208 import table


def main():
    x = table("age")
    z = x[x.reason.eq("ok")]
    groups = {}
    for key, y in [
        ("all", z),
        ("trim", z[~z.month.isin(read(HERE / "results.json")["after"]["best5"])]),
        ("inside", z[z.inside.eq(True)]),
        ("early", z[z.month < "2024"]),
        ("later", z[z.month >= "2024"]),
    ]:
        groups[key] = [
            [
                d,
                len(v),
                float(v.new_resid.mean() * 100),
                float(v.other_resid.mean() * 100),
            ]
            for d, v in y.groupby("month")
        ]
    out = json.dumps(groups, separators=(",", ":"), allow_nan=False)
    (HERE / "viewer.html").write_text(
        (HERE / "template.html").read_text().replace("/*DATA*/null", out)
    )


if __name__ == "__main__":
    main()
