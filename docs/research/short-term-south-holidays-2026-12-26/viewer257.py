"""Build an offline chart of all five accounts and an event browser."""

import csv
import json

from calendar257 import HERE


def read(name):
    with (HERE / name).open() as f:
        return list(csv.DictReader(f))


def main():
    summary = json.loads((HERE / "results.json").read_text())["stats"]
    events = {r["R"]: r for r in read("episodes.csv")}
    data = {}
    for rule, s in summary.items():
        rows = []
        end = ""
        for r in read("orders.csv"):
            if r["rule"] != rule:
                continue
            e = events[r["R"]]
            skipped = r["buy"] <= end
            if not skipped:
                end = r["sell"]
            rows.append(
                [
                    r["buy"],
                    r["sell"],
                    e["holiday"],
                    float(r["net"]),
                    float(r["diff"]),
                    float(e["activity"]),
                    skipped,
                ]
            )
        data[rule] = {"summary": s, "rows": rows}
    daily = read("daily.csv")
    for k, x in data.items():
        x["line"] = [
            [r["day"], round(float(r[k]), 7)]
            for i, r in enumerate(daily)
            if i in (0, len(daily) - 1)
            or daily[i - 1][k] != r[k]
            or daily[i + 1][k] != r[k]
        ]
    template = (HERE / "viewer.template").read_text()
    (HERE / "viewer.html").write_text(
        template.replace(
            "@DATA@", json.dumps(data, ensure_ascii=False, separators=(",", ":"))
        )
    )


if __name__ == "__main__":
    main()
