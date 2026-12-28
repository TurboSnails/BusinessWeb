"""Freeze the L-144 completion reference for the follow-up audit only."""

import json
import re

import pandas as pd
from labels376 import HERE, amounts, asof, normalize, save


def freeze():
    source = HERE.parents[2] / "research-py/factor-data/cn/esop_event.parquet"
    a = pd.read_parquet(
        source,
        filters=[
            ("kind", "=", "complete"),
            ("ann_date", ">=", pd.Timestamp("2015-01-01")),
            ("ann_date", "<", pd.Timestamp("2023-08-01")),
        ],
    )
    assert len(a) == a.ann_id.nunique() == 1461
    a = a.sort_values(["ann_date", "code", "ann_id"])[
        ["code", "ann_date", "ann_id", "title", "pdf_url", "stock_source", "shares"]
    ]
    a.ann_date = a.ann_date.dt.strftime("%Y-%m-%d")
    a.pdf_url = a.pdf_url.str.replace("http://", "https://", regex=False)
    out = []
    for r in a.to_dict("records"):
        n = r.pop("shares")
        valid = (
            r["stock_source"] == "二级市场"
            and pd.notna(n)
            and n > 0
            and n == int(n)
            and re.search("购|买入|建仓", r["title"])
            and not re.search(
                "出售|卖出|清算|终止|减持|解锁|变更|回购|修订|更正|届满|转让|过户",
                r["title"],
            )
        )
        check = ""
        if valid:
            path = (
                source.parent / "raw/disclose/esop_text" / (str(r["ann_id"]) + ".json")
            )
            original = json.loads(path.read_text())["text"]
            text = normalize(original)
            if str(r["ann_id"]) == "1209295646":
                assert (
                    "5,43,500" in original
                    and n == 543500
                    and abs(17994740 / n - 33.11) < 0.01
                )
                check = "comma"
            else:
                assert n in {qty for qty, _ in amounts(text)}, r["ann_id"]
                check = "match"
        out.append(
            dict(
                **r,
                date=asof(r),
                check=check,
                cls="C" if valid else "U",
                qty=int(n) if valid else "",
            )
        )
    print(len(out), sum(r["cls"] == "C" for r in out))
    save("complete", out)


if __name__ == "__main__":
    freeze()
