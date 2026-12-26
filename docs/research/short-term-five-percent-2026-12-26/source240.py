"""Freeze a broad title set before reviewing issuer disclosures or prices."""

import itertools
import json
import re
import unicodedata
from collections import Counter
from datetime import date

from fetch240 import CACHE, END, HERE, KEYS, START, f


def clean(text):
    return re.sub(r"\s+", "", unicodedata.normalize("NFKC", text))


def classify(code, title):
    t = clean(title)
    if not re.fullmatch(r"(60|68|00|30)\d{4}", code):
        return "market"
    if "公告" not in t or re.search(
        "更正|补充|更新|修订|澄清|意见|回复|核查|取消|作废|减持|减少|低于|下降|降至|跌破|稀释|债券|转债|B股|H股|员工持股计划|拟增持|回购比例",
        t,
        re.IGNORECASE,
    ):
        return "exclude"
    if not re.search("股东|持股|董事|控制人|增持|举牌", t):
        return "holder"
    if not re.search(
        r"举牌|(?:达到|增至|超过|增加至|上升至|增持至|达到或超过|达)(?:公司|其|持股|总股本|股本总额|股份总额|已发行|的|比例|发行股份|有表决权|股份|股本|股票|持有|数量){0,7}(?<![.\d])5(?:\.\d+)?%",
        t,
    ):
        return "text"
    if (
        re.search("变动达到|变动累计达到|变动比例达到|变动超过|变动比例超过", t)
        and "增持" not in t
    ):
        return "unsigned"
    if re.search(
        "被动|回购注销|转让|非公开发行|认购|出借|受让|拍卖|划转|过户|转增|换股|股本减少|间接持股主体变更",
        t,
    ):
        return "mechanical"
    return "candidate"


def normalize(a):
    d = max(a["stamp"][:10], date.fromisoformat(a["path"].split("/")[1]).isoformat())
    return {
        **a,
        "code": a["stock"],
        "date": d,
        "group": classify(a["stock"], a["title"]) if START <= d <= END else "late",
    }


def source():
    batches = f.read(HERE / "titles.json.gz")
    for key in KEYS:
        cells = sorted(
            (b for b in batches if b["key"] == key), key=lambda b: b["start"]
        )
        assert cells[0]["start"] == START and cells[-1]["end"] == END
        assert all(
            (date.fromisoformat(v["start"]) - date.fromisoformat(u["end"])).days == 1
            for u, v in itertools.pairwise(cells)
        )
    uniq = {}
    for b in batches:
        assert len(b["rows"]) == b["n"]
        for a in b["rows"]:
            z = normalize(a)
            assert uniq.setdefault(z["id"], z) == z
    tags = sorted(uniq.values(), key=lambda a: (a["date"], a["id"]))
    return [r for r in tags if r["group"] in ("candidate", "mechanical")], {
        "raw": sum(b["n"] for b in batches),
        "ids": len(uniq),
        "counts": Counter(r["group"] for r in tags),
        "pages": sum(len(b["sha256"]) for b in batches),
    }


def draft():
    rows = {}
    for p in sorted(CACHE.glob("*.json")):
        for r in json.loads(p.read_bytes())["announcements"] or []:
            s = re.sub(r"</?em>|\s", "", r["announcementTitle"])
            if (
                classify(r["secCode"], s) in ("candidate", "mechanical")
                and r["adjunctUrl"].startswith("finalpage/")
                and r["adjunctUrl"].split("/")[1] <= END
            ):
                rows[r["announcementId"]] = {
                    "id": r["announcementId"],
                    "code": r["secCode"],
                    "path": r["adjunctUrl"],
                    "title": s,
                }
    return sorted(rows.values(), key=lambda a: a["id"])


if __name__ == "__main__":
    z = source()[0] if (HERE / "titles.json.gz").exists() else draft()
    print(len(z))
    for a in z:
        print(a["id"], a["code"], a["title"])
