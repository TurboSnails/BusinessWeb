"""Inspect order prices and the paired delays without a network connection."""

import csv
import json

from fetch199 import HERE


def main():
    data = {}
    for r in csv.DictReader((HERE / "trades.csv").read_text().splitlines()):
        if r["used"] != "True":
            continue
        t = data.setdefault(
            r["code"],
            {
                "entry": r["entry"],
                "end": r["end"],
                "cap": float(r["cap"]),
                "prices": {},
            },
        )
        t["prices"]["0"] = [
            float(r[k]) for k in ("open_buy", "open_sell", "base15_pnl")
        ]
        t["prices"][r["minutes"]] = [
            float(r[k]) for k in ("next_buy", "next_sell", "both15_pnl")
        ]
    html = (
        (HERE / "inspect.template")
        .read_text()
        .replace("/*DATA*/", json.dumps(data, separators=(",", ":")))
    )
    (HERE / "inspect.html").write_text(html)


if __name__ == "__main__":
    main()
