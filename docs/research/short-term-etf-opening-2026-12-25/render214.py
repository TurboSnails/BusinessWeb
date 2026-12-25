"""Offline diagnostic using only precomputed order-level detail."""

import json

from fetch214 import HERE, read


def main():
    data = read(HERE / "diagnostic.json.gz")["details"]
    common = read(HERE / "common.json")
    for m, rows in data.items():
        out = []
        for e in rows:
            z = e["self"]
            p = e.get("other", {})
            if "later" not in z:
                continue
            out.append(
                [
                    e["entry"],
                    e["code"],
                    e["ex"],
                    not z["flags"],
                    *[z[k] * 10000 for k in ["opening", "buy", "sell", "later"]],
                    z["qty"],
                    z["volume"],
                    e["peer"],
                    not p.get("flags"),
                    p.get("gross"),
                    p.get("later_gross"),
                ]
            )
        data[m] = sorted(out, reverse=True)
    data["common"] = {
        k: [[r["entry"], r["code"]] for r in z["rows"]] for k, z in common.items()
    }
    (HERE / "viewer.html").write_text(
        (HERE / "viewer.template")
        .read_text()
        .replace("DATASET", json.dumps(data, separators=(",", ":")))
    )


if __name__ == "__main__":
    main()
