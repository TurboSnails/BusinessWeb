"""Filter and deduplicate archived resumption titles independently of prices."""

import gzip
import json
import re
import unicodedata
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
DROP = "延期|延迟|延后|推迟|暂不|暂缓|不予复牌|无法复牌|不能复牌|继续停牌|预计复牌|可能复牌|停复牌|基金|债券|转债|中介|独立董事|核查意见|律师|财务顾问|保荐|证券股份|更正|补充|修订|取消复牌|撤销复牌"
STOP = "终止|中止|放弃|未获通过|未通过|不予核准|未获核准"


def classify(code, title):
    s = re.sub(r"\s", "", unicodedata.normalize("NFKC", title))
    if not re.fullmatch(r"(?:00|30|60|68)[0-9]{4}", code):
        return "market"
    if "复牌" not in s or re.search(DROP, s):
        return "exclude"
    return "stop" if re.search(STOP, s) else "other"


def source():
    pages = json.loads(gzip.decompress((HERE / "pages.json.gz").read_bytes()))
    rows = {}
    for page in pages:
        for r in page["rows"]:
            assert page["a"] <= r["stamp"][:10] <= page["b"]
            assert rows.setdefault(r["id"], r) == r
    years = {
        p["a"][:4]: [
            p["count"],
            sum(r["stamp"].startswith(p["a"][:4]) for r in rows.values()),
        ]
        for p in pages
        if p["a"].endswith("-01-01")
        and p["b"].endswith(("-12-31", "-07-31"))
        and p["page"] == 1
    }
    tags = Counter()
    out = []
    for r in rows.values():
        k = classify(r["code"], r["title"])
        tags[k] += 1
        if k in ("stop", "other"):
            out.append({**r, "kind": k})
    return out, {
        "years": years,
        "pages": len(pages),
        "distinct": len(rows),
        "counts": tags,
    }
