"""Title-only flags. No issuer lists or return data used for classification."""

import gzip
import json
import re
import unicodedata
from collections import Counter
from datetime import date
from pathlib import Path

import pandas as pd

HERE = Path(__file__).resolve().parent
KEYS = {
    "reg": "药品注册证书",
    "old": "药品注册批件",
    "equiv": "一致性评价",
    "trial": "临床试验批准",
}
KINDS = "REC"


def tag(code, title):
    if not re.fullmatch("(00|30|60|68)[0-9]{4}", code):
        return "market"
    s = re.sub(r"[\s《》]", "", unicodedata.normalize("NFKC", title))
    if re.search(
        "撤销|取消|不予|未通过|未获|不通过|更正|修订|补充公告|澄清|风险提示|问询|回复|终止|受理|转让|放弃|失效|无法|进展|暂缓|拟|变更|再注册|董事会决议|法律意见|上市许可持有人变动",
        s,
    ):
        return "exclude"
    win = bool(re.search("获|取得|收到|接到|拿到", s))
    r = win and ("药品注册证书" in s or "药品注册批件" in s)
    e = "一致性评价" in s and "通过" in s
    c = win and "临床试验批准" in s
    matched = [k for k, b in zip(KINDS, [r, e, c], strict=True) if b]
    if len(matched) > 1:
        return "mixed"
    return matched[0] if matched else "other"


def source():
    docs = {}
    counts = {}
    for name in KEYS:
        pages = json.loads(gzip.decompress((HERE / (name + ".json.gz")).read_bytes()))
        for y in range(2010, 2024):
            part = [p for p in pages if p["a"][:4] == str(y)]
            rows = [r for p in part for r in p["rows"]]
            n = len({r["id"] for r in rows})
            assert n == part[0]["count"]
            counts[name + str(y)] = n
            for r in rows:
                assert docs.setdefault(r["id"], r) == r
    out = []
    tags = Counter()
    for r in docs.values():
        d = max(
            r["stamp"][:10], date.fromisoformat(r["path"].split("/")[1]).isoformat()
        )
        kind = tag(r["code"], r["title"]) if d <= "2023-07-31" else "late"
        tags[kind] += 1
        if kind in list(KINDS):
            out.append(dict(**r, date=d, kind=kind))
    return pd.DataFrame(out), {"unique": len(docs), "counts": counts, "tags": tags}


def events(z, cal):
    z = z.copy()
    z["date"] = pd.to_datetime(z.date)
    z["t"] = cal.searchsorted(z.date)
    z["day"] = cal[z.t]
    z = z.sort_values(["code", "t", "kind", "date", "id"]).drop_duplicates(
        ["code", "t", "kind"]
    )
    z["gapDays"] = z.groupby(["code", "kind"]).day.diff().dt.days
    z["fresh"] = ~z.gapDays.between(1, 365)
    z["mixed"] = z.duplicated(["code", "t"], keep=False)
    z = z.drop_duplicates(["code", "t"])
    return (
        z[z.day.between("2011-01-01", "2023-07-31")]
        .sort_values(["day", "code"])
        .reset_index(drop=True)
    )


if __name__ == "__main__":
    raw, s = source()
    print(s)
    print(raw.groupby([raw.date.str[:4], "kind"]).size().unstack())
