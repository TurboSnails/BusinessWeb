"""Frozen CNINFO title classification. No returns or future filings."""

import gzip
import json
import re
import unicodedata
from collections import Counter
from datetime import date
from pathlib import Path

import pandas as pd

HERE = Path(__file__).resolve().parent
KINDS = "AB"
KEYS = ("行政处罚",)
EXCLUDE = "更正|修订|补充|问询|回复|意见|核查|澄清|摘要|报告书|董事会决议|监事会决议|拟|破产|股东|控制人|实控人|董事|监事|高管|高级管理|董监高|原任|前任|时任|离任|子公司|分公司|参股|关联方|标的公司|不予|免予|不再|未收到|尚未|撤销|终止|失效|不服|复议|诉讼|律师|独董|非本公司"


def tag(code, title):
    if not re.fullmatch("(00|30|60|68)[0-9]{4}", code):
        return "market"
    s = re.sub(r"[\s《》]", "", unicodedata.normalize("NFKC", title))
    if "公告" not in s or re.search(EXCLUDE, s):
        return "exclude"
    if not re.search("收到|收悉|接到", s):
        return "other"
    decision = "行政处罚决定书" in s
    warning = bool(re.search("行政处罚(?:及市场禁入)?事先(?:听证)?告知书", s))
    if decision and warning:
        return "conflict"
    if decision:
        return "A"
    if warning:
        return "B"
    return "other"


def source():
    docs = {}
    counts = {}
    for key in KEYS:
        seen = set()
        for p in json.loads(gzip.decompress((HERE / (key + ".json.gz")).read_bytes())):
            y = p["a"][:4]
            item = counts.setdefault(key + y, [p["count"], set()])
            for r in p["rows"]:
                item[1].add(r["id"])
                seen.add(r["id"])
                assert docs.setdefault(r["id"], r) == r
        assert len(seen) == sum(
            v[0] for name, v in counts.items() if name.startswith(key)
        )
    rows = []
    tags = Counter()
    for r in docs.values():
        d = max(
            r["stamp"][:10], date.fromisoformat(r["path"].split("/")[1]).isoformat()
        )
        k = tag(r["code"], r["title"]) if d <= "2023-07-31" else "late"
        tags[k] += 1
        if k in KINDS:
            rows.append({**r, "date": d, "kind": k})
    assert all(n == len(ids) for n, ids in counts.values())
    return pd.DataFrame(rows), {
        "counts": {k: n for k, (n, ids) in counts.items()},
        "unique": len(docs),
        "tags": tags,
    }


def events(raw, cal):
    z = raw.copy()
    z["date"] = pd.to_datetime(z.date)
    z["t"] = cal.searchsorted(z.date)
    z["day"] = cal[z.t]
    z = z.sort_values(["code", "t", "date", "id"])
    key = ["code", "t"]
    z["mixed"] = z.groupby(key).kind.transform("nunique").gt(1)
    # The nearest earlier warning can be outside the investable universe.
    prior = z.date.where(z.kind.eq("B") & ~z.mixed).groupby(z.code).ffill()
    z["prior"] = prior.groupby(z.code).shift()
    z = z.drop_duplicates(key).copy()
    gap = (z.date - z.prior).dt.days
    z["linked"] = z.kind.eq("A") & ~z.mixed & gap.between(1, 365)
    return (
        z[z.day.between("2014-01-01", "2023-07-31")]
        .sort_values(["day", "code"])
        .reset_index(drop=True)
    )


if __name__ == "__main__":
    print(source()[1])
