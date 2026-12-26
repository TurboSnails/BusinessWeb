"""Render one self-contained comparison across the exact research dates."""

import json
from pathlib import Path

import pandas as pd

HERE = Path(__file__).resolve().parent


def render():
    f = pd.read_csv(HERE / "batches.csv").merge(
        pd.read_csv(HERE / "fund.csv")[["rule", "entry", "diff"]],
        on=["rule", "entry"],
        how="left",
        validate="1:1",
    )
    source = json.loads((HERE / "notices.json").read_text())
    f["url"] = f.announced.map({r["announced"]: r["url"] for r in source})
    assert len(f) == 86 and f.url.str.startswith("https://www.csindex.com.cn/").all()
    s = f[
        [
            "rule",
            "entry",
            "announced",
            "effective",
            "n",
            "net",
            "A",
            "B",
            "diff",
            "url",
            "uncertain",
        ]
    ].to_json(orient="records", double_precision=15)
    return (HERE / "viewer.template").read_text().replace("DATA_HERE", s)


if __name__ == "__main__":
    (HERE / "viewer.html").write_text(render())
