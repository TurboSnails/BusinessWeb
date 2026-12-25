"""Compile a standalone local chart from the archived daily books."""

import json

from market196 import HERE, read


def main():
    books = read(HERE / "book.json.gz")
    out = {}
    for stage, fees in books.items():
        out[stage] = {"dates": [r[0] for r in fees["15"]["path"]]}
        for fee, x in fees.items():
            out[stage][fee] = {
                "nav": [round(r[3], 2) for r in x["path"]],
                "stats": x["summary"],
                "positions": [[r["venue"], round(r["pnl"], 6)] for r in x["orders"]],
            }
    data = json.dumps(out, separators=(",", ":"), allow_nan=False)
    html = (HERE / "chart.template").read_text().replace("/*ARCHIVE*/", data)
    (HERE / "chart.html").write_text(html)


if __name__ == "__main__":
    main()
