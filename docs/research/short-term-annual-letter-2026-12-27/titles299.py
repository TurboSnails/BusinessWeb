"""Title-only chronology. Sorting after date normalization keeps later letters out of earlier signals."""

import gzip
import json
import re
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
DROP = "证监|监管局|半年|半年度|中报|一季|三季|季度报告|募集|发行|再融资|收购|重组|挂牌|审核问询|关注函|会计师|会计所|事务所|审计师|律师|评估|保荐|财务顾问|独立董事|独董|中介|监事|证券股份|证券有限|核查|意见|专项说明|风险提示|警示|更正|补充|更新|修订|修正|部分问题|提示性|进展|取消|撤销|再次问询|第二轮|二次问询"


def classify(code, title):
    s = re.sub(r"\s", "", unicodedata.normalize("NFKC", title))
    if not re.fullmatch(r"(?:00|30|60|68)[0-9]{4}", code):
        return "market"
    if not re.search("年报|年度报告", s) or "问询函" not in s:
        return "words"
    if re.search(DROP, s):
        return "exclude"
    if "回复" not in s and "回函" not in s:
        return "other"
    if "公告" not in s:
        return "noAnn"
    if re.search("延期|延迟|延后|推迟|延长", s):
        return "delay"
    return "reply"


def chronological(rows):
    by = defaultdict(list)
    for r in rows:
        tag = classify(r["code"], r["title"])
        if tag in ("delay", "reply"):
            by[r["code"], r["stamp"][:4]].append((r, tag))
    chosen = []
    for group in by.values():
        dates = set()
        for r, tag in sorted(
            group, key=lambda e: (e[0]["stamp"][:10], e[1] != "reply", e[0]["id"])
        ):
            d = r["stamp"][:10]
            if d in dates:
                continue
            if tag == "reply" or len(dates) < 2:
                chosen.append(
                    {
                        **r,
                        "kind": tag,
                        "before": len(dates),
                        "firstDelay": min(dates) if dates else "",
                    }
                )
            if tag == "reply":
                break
            dates.add(d)
    return sorted(chosen, key=lambda r: (r["stamp"][:10], r["code"], r["id"]))


def collect(pages):
    rows = {}
    years = {}
    for page in pages:
        for r in page["rows"]:
            assert page["a"] <= r["stamp"][:10] <= page["b"]
            assert rows.setdefault(r["id"], r) == r
    for year in range(2015, 2024):
        y = str(year)
        reported = [
            p["count"]
            for p in pages
            if p["a"] == y + "-01-01"
            and p["b"] == y + ("-12-31" if year < 2023 else "-07-31")
        ]
        years[y] = [
            max(reported, default=0),
            sum(v["stamp"].startswith(y) for v in rows.values()),
        ]
    a = chronological(rows.values())
    return a, {
        "years": years,
        "pages": len(pages),
        "distinct": len(rows),
        "filter": Counter(classify(r["code"], r["title"]) for r in rows.values()),
        "signals": len(a),
        "groups": Counter(r["kind"] + str(min(r["before"], 2)) for r in a),
    }


def source():
    return collect(json.loads(gzip.decompress((HERE / "pages.json.gz").read_bytes())))


if __name__ == "__main__":
    print(source()[1])
