"""Public announcement title and the previous 365 days of disclosure history only."""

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
EXCLUDE = "进展|更正|修订|补充|澄清|回复|审核|问询|提示|撤回|撤销|取消|冲回|退回|返还|退还|退缴|退补|拟|未收到|未获得|尚未|终止|调整|预计|预告|批复|获批|申请|说明|政策|报告|函件|公示|决议|董事会|核查|意见|通知|退税|转回|放弃|不予|不再|资格|变更"


def tag(code, title):
    if not re.fullmatch("(00|30|60|68)[0-9]{4}", code):
        return "market"
    s = re.sub(r"[\s《》]", "", unicodedata.normalize("NFKC", title))
    if re.search(EXCLUDE, s) or "公告" not in s or "政府补助" not in s:
        return "exclude"
    if re.search("收到.{0,12}政府补助", s):
        return "receipt"
    if "收到" not in s and re.search("获得.{0,12}政府补助", s):
        return "award"
    return "other"


def source():
    docs = {}
    counts = {}
    for p in json.loads(gzip.decompress((HERE / "subsidy.json.gz").read_bytes())):
        y = p["a"][:4]
        counts.setdefault(y, [p["count"], set()])
        for r in p["rows"]:
            counts[y][1].add(r["id"])
            assert docs.setdefault(r["id"], r) == r
    rows = []
    tags = Counter()
    for r in docs.values():
        d = max(
            r["stamp"][:10], date.fromisoformat(r["path"].split("/")[1]).isoformat()
        )
        label = tag(r["code"], r["title"]) if d <= "2023-07-31" else "late"
        tags[label] += 1
        if label in ("receipt", "award"):
            rows.append({**r, "date": d, "label": label})
    return pd.DataFrame(rows), {
        "counts": {y: [n, len(ids)] for y, (n, ids) in counts.items()},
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
    z["mixed"] = z.groupby(key).label.transform("nunique").gt(1)
    z = z.drop_duplicates(key).copy()
    z["previous"] = z.groupby("code").day.shift()
    recent = (z.day - z.previous).dt.days.le(365)
    z["kind"] = z.label.map({"receipt": "A", "award": "C"})
    z.loc[recent, "kind"] = z.loc[recent, "label"].map({"receipt": "B", "award": "D"})
    z.loc[z.mixed, "kind"] = "mixed"
    return (
        z[z.day.between("2011-01-01", "2023-07-31")]
        .sort_values(["day", "code"])
        .reset_index(drop=True)
    )


if __name__ == "__main__":
    raw, stats = source()
    print(stats)
