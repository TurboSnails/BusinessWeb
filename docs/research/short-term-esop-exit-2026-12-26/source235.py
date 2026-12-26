"""Public title categories. No prices, order status or future disclosures."""

import hashlib
import re
import unicodedata
from collections import Counter
from datetime import date

from fetch235 import END, HERE, START, write

# isort: split
from quotes209 import read

RULES = "UWXAQV"
GROUPS = ("unlock", "warning", "extend", "sold")


def clean(s):
    return re.sub(r"\s+", "", unicodedata.normalize("NFKC", s))


def classify(code, title):
    s = clean(title)
    if not re.fullmatch(r"(60|68|00|30)[0-9]{4}", code):
        return "market"
    if "员工持股计划" not in s or "公告" not in s:
        return "text"
    if re.search(
        "已取消|更正|补充|修订|核查|意见|回复|更新|作废|撤销|决议|律师|法律|财务顾问|过户|划转|转让|可转债|债券|H股|B股|终止上市|子公司|持有人会议通知",
        s,
        re.IGNORECASE,
    ):
        return "exclude"
    sold = bool(
        re.search(
            "(出售|卖出|减持)(完毕|完成)|完成(全部)?(股份|股票)?(出售|卖出|减持)|全部(出售|卖出|减持)",
            s,
        )
    )
    if sold:
        if re.search(
            "部分|第.{1,4}批|未全部|尚未|拟出售|拟减持|拟卖出|拟全部|即将|展期|延期|延长",
            s,
        ):
            return "ambiguous"
        return "sold"
    if re.search("出售|卖出|减持|清算|终止", s):
        return "other"
    unlock = bool(re.search("锁定期.{0,6}(届满|到期|结束)", s))
    extend = bool(re.search("展期|延长|延期", s))
    due = bool(re.search("存续期.{0,10}(届满|到期)", s))
    if unlock:
        return "unlock" if not (extend or due) else "ambiguous"
    if re.search("拟|未能|未获|不予|取消|不再|未通过", s):
        return "ambiguous"
    if extend:
        if due:
            if re.search("(届满|到期).{0,8}(展期|延长|延期)", s):
                return "extend"
            return "warning" if "提示" in s else "ambiguous"
        return "extend"
    if due and re.search("即将|将于|提示", s):
        return "warning"
    return "other"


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
        )[:8]
    ]


if __name__ == "__main__":
    tags, stats = source()
    write(HERE / "tags.json.gz", tags)
    print(stats)
