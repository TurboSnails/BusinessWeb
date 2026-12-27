"""Freeze only effective status changes. No present-day stock names."""

import gzip
import json
import re
from datetime import date
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]


def roster():
    data = json.loads(
        (ROOT / "research-py/factor-data/cn/raw/pit/p_stock2117_all.json").read_bytes()
    )
    return [
        {
            "code": r["SECCODE"],
            "day": r["VARYDATE"],
            "decl": r["DECLAREDATE"],
            "kind": r["F006V"],
        }
        for r in data["records"]
        if "2010" <= r["VARYDATE"] <= "2023-07-31"
        and r["SECCODE"][0] in "036"
        and "摘帽" in str(r["F006V"])
    ]


def candidates():
    docs = {}
    for f in ["pages", "older"]:
        for p in json.loads(gzip.decompress((HERE / (f + ".json.gz")).read_bytes())):
            for r in p["rows"]:
                s = re.sub(r"\s", "", r["title"])
                if "撤销" not in s or re.search(
                    "申请|提交|律师|核查|意见|答复|补充|更正|风险提示|进展|不予|未获|继续|延期|尚未|实施其他|实行其他|部分|争取|叠加|问询|措施",
                    s,
                ):
                    continue
                d = max(r["stamp"][:10], r["path"].split("/")[1])
                docs[r["id"]] = dict(**r, d=d)
    return list(docs.values())


def combine():
    docs = candidates()
    out = roster()
    for a in out:
        hits = [
            r
            for r in docs
            if r["code"] == a["code"]
            and 0
            < (date.fromisoformat(a["day"]) - date.fromisoformat(r["d"])).days
            <= 10
        ]
        if hits:
            a.update(max(hits, key=lambda x: (x["d"], x["id"])))
    return out


if __name__ == "__main__":
    rows = combine()
    assert len({(r["day"], r["code"]) for r in rows}) == len(rows)
    (HERE / "roster.json").write_text(
        json.dumps(rows, ensure_ascii=False, indent=1) + "\n"
    )
    for r in rows:
        if "id" in r:
            print(r["title"])
