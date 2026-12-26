"""Classify before looking at returns. Preserve original publication dates and paths."""

import hashlib
import re
import unicodedata
from collections import Counter
from datetime import date

from fetch228 import HERE, write

# isort: split
from quotes209 import read

RULES = "ACNDVF"
START = "2017-05-27"
END = "2023-08-11"


def clean(s):
    return re.sub(r"\s+", "", unicodedata.normalize("NFKC", s))


def classify(code, title):
    s = clean(title)
    if not re.fullmatch(r"(60|68|00|30)[0-9]{4}", code):
        return "market"
    if re.search(
        "已取消|更正|补充|修订|意见|回复|更新|作废|撤销|被动|误操作|员工持股|增持|短线交易|司法|违规|回购|减持可转债|协议转让|H股|B股",
        s,
        re.IGNORECASE,
    ):
        return "other"
    if re.search("预披露|新.{0,3}减持计划|继续减持|另行减持|后续减持计划|届满|到期", s):
        return "mixed"
    if not all(x in s for x in ("减持", "计划", "公告")):
        return "text"
    if "提前终止" in s:
        return "stop"
    if re.search("提前完成|提前实施完毕", s) and not re.search("终止|结束", s):
        return "complete"
    return "ambiguous"


def labels(group, s):
    stop = group == "stop"
    control = bool(re.search("控股股东|实际控制人|实控人", s))
    return {
        "A": stop,
        "C": stop and control,
        "N": stop and not control,
        "F": group == "complete",
    }


def sample(r):
    return r["group"] == "complete" or (
        r["group"] == "stop" and hashlib.sha256(r["id"].encode()).digest()[0] < 32
    )


def normalize(a):
    path = a["path"]
    published = max(a["stamp"][:10], date.fromisoformat(path.split("/")[1]).isoformat())
    return {
        **a,
        "code": a["stock"],
        "date": published,
        "group": classify(a["stock"], a["title"]) if published <= END else "late",
    }


def source():
    batches = read(HERE / "titles.json.gz")
    unique = {}
    for batch in batches:
        for a in batch["rows"]:
            r = normalize(a)
            if r["id"] in unique:
                assert r == unique[r["id"]]
            unique[r["id"]] = r
    tags = list(unique.values())
    return tags, {
        "raw": sum(b["n"] for b in batches),
        "unique": len(tags),
        "reasons": Counter(r["group"] for r in tags),
        "path_later": sum(r["date"] > r["stamp"][:10] for r in tags),
    }


if __name__ == "__main__":
    tags, counts = source()
    print(counts, sum(map(sample, tags)))
    write(HERE / "tags.json.gz", tags)
