"""Standalone visual comparison, with the original event dates preserved."""

import json

from compare258 import HERE, read


def main():
    raw = read(HERE / "early.csv")
    checked = read(HERE / "reconciled.csv")
    rows = []
    for a, b in zip(
        raw + read(HERE / "original.csv"),
        checked + read(HERE / "original.csv"),
        strict=True,
    ):
        assert (a["buy"], a["sell"]) == (b["buy"], b["sell"])
        rows.append(
            [
                a["rule"],
                a["buy"],
                a["sell"],
                int(a["days"]),
                *[float(z[k]) for z in [a, b] for k in ["net", "diff"]],
                int(a["cn_open"]) if "cn_open" in a else None,
            ]
        )
    (HERE / "viewer.html").write_text(
        (HERE / "viewer.template")
        .read_text()
        .replace("@ROWS@", json.dumps(rows, separators=(",", ":")))
    )


if __name__ == "__main__":
    main()
