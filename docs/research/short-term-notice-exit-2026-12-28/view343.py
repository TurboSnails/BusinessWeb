"""Plot actual month-end balances. Attribute changes by notice day separately."""

import json
import re

import pandas as pd
from original343 import HERE, RULES, A, load, read


def monthly(frame, field):
    return frame.groupby(frame.day.str[:7])[field].last().round().astype(int)


def build():
    test = load(HERE / "results.json")["tests"]
    timing = load(HERE / "timing.json")
    orig = read("original")
    paths = pd.concat([read("curves"), read("timing_curves")])
    decisions = pd.concat([read("decisions"), read("timing")])
    urls = (
        pd.read_csv(A / "events.csv.gz", usecols=["id", "path"], dtype=str)
        .set_index("id")
        .path
    )
    out = {}
    for k in RULES:
        book = k[:-1]
        record = {
            "p": test[k]["holm"],
            "t": test[k]["direct"]["t_hac"],
            "peer": test[k]["pair"]["sum"],
            "before": timing[k]["before"],
            "same": timing[k]["same"],
            "cases": {},
        }
        for mode in ["base", "late", "stress", "marked", "after"]:
            src = "stress" if mode == "stress" else "base"
            old = monthly(orig[(orig.book == book) & (orig["mode"] == src)], "nav")
            now = monthly(paths[(paths.rule == k) & (paths["mode"] == mode)], "nav2")
            assert old.index.equals(now.index)
            rows = decisions[(decisions.rule == k) & (decisions["mode"] == mode)]
            r = (timing[k] if mode in ("marked", "after") else test[k])[mode]
            cases = []
            for item in [
                rows.nlargest(1, "gain").iloc[0],
                rows.nsmallest(1, "gain").iloc[0],
            ]:
                link = urls[item.id]
                assert re.fullmatch(r"finalpage/[0-9-]+/[0-9]+[.][pP][dD][fF]", link)
                cases.append(
                    [
                        item.code,
                        item.buy,
                        item.day,
                        item.early,
                        item.sold,
                        round(item.gain),
                        link,
                    ]
                )
            assert len(rows) == r["hits"] and abs(rows.gain.sum() - r["gain"]) < 1e-6
            record["cases"][mode] = {
                **{
                    f: r[f]
                    for f in [
                        "hits",
                        "advanced",
                        "days",
                        "blocked",
                        "gain",
                        "old",
                        "end",
                        "dd",
                        "dd0",
                        "avoided",
                        "missed",
                    ]
                },
                "oldCurve": old.tolist(),
                "newCurve": now.tolist(),
                "examples": cases,
            }
        out[k] = record
    data = json.dumps(
        {"series": out, "months": old.index.tolist()},
        allow_nan=False,
        separators=(",", ":"),
    )
    (HERE / "viewer.html").write_text(
        (HERE / "viewer.tpl").read_text().replace("__ROWS__", data)
    )


if __name__ == "__main__":
    build()
