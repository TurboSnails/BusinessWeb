"""Public title categories. No prices, order status or future disclosures."""

import hashlib
import re
import unicodedata
from collections import Counter
from datetime import date

from fetch233 import END, HERE, KEYS, START, write

# isort: split
from quotes209 import read

RULES = "WAFRUV"
GROUPS = ("warning", "active", "finish")


def clean(s):
    return re.sub(r"\s+", "", unicodedata.normalize("NFKC", s))


def classify(code, title):
    s = clean(title)
    if not re.fullmatch(r"(60|68|00|30)[0-9]{4}", code):
        return "market"
    if not any(k in s for k in KEYS) or "公告" not in s:
        return "text"
    if re.search(
        "已取消|更正|补充|修订|核查|意见|回复|更新|作废|撤销|未经|员工持股|短线交易|拍卖|过户|划转|转让|可转债|债券|H股|B股|终止上市",
        s,
        re.IGNORECASE,
    ):
        return "exclude"
    if not re.search(
        "股东|控制人|实控人|一致行动人|董事|监事|高管|高级管理人员|董监高|持股", s
    ):
        return "holder"
    end = bool(
        re.search(
            "(减持|处置).{0,10}(完成|完毕|结束|结果|届满|提前终止)|终止.{0,8}被动减持",
            s,
        )
    )
    warn = bool(
        re.search(
            "预披露|可能|拟被|预计|面临|存在.{0,16}风险|将被|或将|被动减持.{0,5}风险的",
            s,
        )
    )
    progress = bool(
        re.search(
            "进展|过半|累计|达到|超过|已被|遭遇|导致|再次|发生|出现|被动减持达", s
        )
    )
    if warn and (end or progress):
        return "mixed"
    if end:
        return "finish"
    if warn or ("计划" in s and not progress):
        return "warning"
    if "风险" in s and not progress:
        return "mixed"
    if "违约处置" in s and not re.search("减持|平仓|卖出", s):
        return "ambiguous"
    return "active"


def normalize(a):
    published = max(
        a["stamp"][:10], date.fromisoformat(a["path"].split("/")[1]).isoformat()
    )
    return {
        **a,
        "code": a["stock"],
        "date": published,
        "group": classify(a["stock"], a["title"])
        if START <= published <= END
        else "late",
    }


def source():
    batches = read(HERE / "titles.json.gz")
    unique = {}
    for b in batches:
        assert b["n"] == len(b["rows"])
        for a in b["rows"]:
            r = normalize(a)
            if r["id"] in unique:
                assert r == unique[r["id"]]
            unique[r["id"]] = r
    tags = sorted(unique.values(), key=lambda r: (r["date"], r["id"]))
    return tags, {
        "raw": sum(b["n"] for b in batches),
        "unique": len(tags),
        "reasons": Counter(r["group"] for r in tags),
        "path_later": sum(r["date"] > r["stamp"][:10] for r in tags),
    }


def sample(tags):
    return [
        r
        for g in GROUPS
        for r in sorted(
            (r for r in tags if r["group"] == g),
            key=lambda x: hashlib.sha256(x["id"].encode()).hexdigest(),
        )[:12]
    ]


if __name__ == "__main__":
    tags, stats = source()
    write(HERE / "tags.json.gz", tags)
    print(stats)
