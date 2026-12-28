"""Build an offline viewer from the locked tables."""

import csv
import gzip
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent


def load(name):
    return json.loads((HERE / (name + ".json")).read_text())


def point(r):
    def notice(prefix):
        if not r[prefix + "ann_id"]:
            return None
        url = r[prefix + "pdf_url"]
        assert url.startswith("https://static.cninfo.com.cn/finalpage/")
        return [
            r[prefix + "date"],
            r[prefix + "title"],
            url,
            int(float(r[prefix + "qty"])) if r[prefix + "qty"] else None,
            r[prefix + "cls"],
        ]

    return [
        r["code"],
        r["cls"],
        int(r["priorV"] == "True"),
        r["outcome"],
        notice(""),
        notice("next_"),
    ]


if __name__ == "__main__":
    with gzip.open(HERE / "pairs.csv.gz", "rt") as f:
        rows = [point(r) for r in csv.DictReader(f)]
    data = {"summary": load("follow"), "trades": load("results")["tests"], "rows": rows}
    html = (HERE / "viewer.tpl").read_text()
    assert html.count("__DATA__") == 1
    (HERE / "viewer.html").write_text(
        html.replace(
            "__DATA__",
            json.dumps(
                data, ensure_ascii=False, separators=(",", ":"), allow_nan=False
            ).replace("<", r"\u003c"),
        )
    )
