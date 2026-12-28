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
KINDS = "ABCD"
KEYS = ("和解", "调解", "撤诉", "判决")
EXCLUDE = "更正|修订|补充|问询|回复|意见|核查|澄清|说明会|摘要|报告书|董事会决议|监事会决议|股东大会|拟|破产|刑事|控股股东|实际控制人|大股东|持股5%|质押|冻结|解禁|解押|解除|不予|未能|未达成|尚未|撤销|终止|失效|不履行|未履行|不服|提起上诉|再审|申请撤诉"


def tag(code, title):
    if not re.fullmatch("(00|30|60|68)[0-9]{4}", code):
        return "market"
    s = re.sub(r"[\s《》]", "", unicodedata.normalize("NFKC", title))
    if "公告" not in s or re.search(EXCLUDE, s):
        return "exclude"
    # A settlement with a withdrawal is treated as one negotiated resolution.
    settled = re.search(
        "(?:达成|签署|签订).{0,16}(?:和解|调解)|(?:收到|收悉|取得).{0,20}调解书", s
    )
    withdrawal = "撤诉" in s
    judgment = "判决" in s
    if judgment and (settled or withdrawal):
        return "conflict"
    if settled:
        return "A"
    if withdrawal:
        return "B"
    if judgment:
        return "D" if re.search("二审|终审", s) else "C"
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
    return pd.DataFrame(rows), dict(
        counts={k: n for k, (n, ids) in counts.items()}, unique=len(docs), tags=tags
    )


def events(raw, cal):
    z = raw.copy()
    z["date"] = pd.to_datetime(z.date)
    z["t"] = cal.searchsorted(z.date)
    z["day"] = cal[z.t]
    z = z.sort_values(["code", "t", "date", "id"])
    key = ["code", "t"]
    z["mixed"] = z.groupby(key).kind.transform("nunique").gt(1)
    z = z.drop_duplicates(key).copy()
    return (
        z[z.day.between("2014-01-01", "2023-07-31")]
        .sort_values(["day", "code"])
        .reset_index(drop=True)
    )


if __name__ == "__main__":
    print(source()[1])
