"""Build a self-contained dashboard. Keep both ends of each flat interval."""

import csv
import json

from fetch260 import HERE, read


def main():
    data = read(HERE / "data.json.gz")
    curves = read(HERE / "curves.json.gz")
    stats = json.loads((HERE / "results.json").read_text())
    with (HERE / "annual.csv").open() as f:
        annual = list(csv.DictReader(f))
    for name, s in stats.items():
        days = sorted(data[name[:3]]["market"])
        days = days[days.index(s["account"]["first_day"]) :]
        vals = curves[name]
        assert len(days) == len(vals)
        s["curve"] = [
            [d, round(v, 2)]
            for i, (d, v) in enumerate(zip(days, vals, strict=True))
            if i in (0, len(vals) - 1) or vals[i - 1] != v or v != vals[i + 1]
        ]
        s["annual"] = [r for r in annual if r["rule"] == name]
    html = (HERE / "viewer.template").read_text()
    (HERE / "viewer.html").write_text(
        html.replace("__DATA__", json.dumps(stats, separators=(",", ":")))
    )


if __name__ == "__main__":
    main()
