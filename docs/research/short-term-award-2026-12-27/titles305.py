"""Stage, buyer and relative value labels fixed independently of stock returns."""

import gzip
import json
import re
import unicodedata
from collections import Counter
from datetime import date
from pathlib import Path

HERE = Path(__file__).resolve().parent
DROP = "更正|补充|更新|修正|修订|修改|澄清|终止|未中标|取消|中止|撤销|放弃|未能|落标|无效|未收到|尚未|变更|质疑|异议|诉讼|仲裁|延期|失效|进展|履行|签订|签署|框架协议|联合声明|核查意见|独立董事|法律意见|保荐|律师|债券|转债"
POSSIBLE = "中标候选|预中标|拟中标|中标公示|中标结果公示"
GRID = "国家电网|南方电网|国网|南网"


def clean(s):
    return re.sub(r"\s", "", unicodedata.normalize("NFKC", s))


def classify(code, title):
    s = clean(title)
    if not re.fullmatch(r"(?:00|30|60|68)[0-9]{4}", code):
        return "market"
    if "中标" not in s or re.search(DROP, s):
        return "exclude"
    if "中标通知书" in s:
        return "notice"
    if re.search(POSSIBLE, s):
        return "candidate"
    return "other"


def ratio(text):
    # Only the first complete accounting ratio, without adding up lots.
    s = clean(text)
    rx = r"占[^。;!?%]{0,48}?(?:营业总?收入|主营业务收入|销售收入)(?:金额|总额|合计|比例|比重|的|为|约|达|到|占比|是|:|,|\(|\)){0,10}([0-9]{1,3}(?:\.[0-9]{1,6})?)%"
    for m in re.finditer(rx, s):
        if re.search("半年|季度|同期|同类|累计|历年|过去三年|当年|未经审计", m[0]):
            continue
        if not re.search(
            "20[0-9]{2}年|上年|上一年|上年度|上一个|最近一年|最近一期|经审计|去年", m[0]
        ):
            continue
        return float(m[1])
    return None


def effective(r):
    m = re.search(r"(\d{4}-\d{2}-\d{2})", r["path"] or "")
    return max(r["stamp"][:10], m[1] if m else "")


def source():
    pages = json.loads(gzip.decompress((HERE / "pages.json.gz").read_bytes()))
    rows = {}
    for page in pages:
        for r in page["rows"]:
            assert page["a"] <= r["stamp"][:10] <= page["b"]
            assert rows.setdefault(r["id"], r) == r
    years = {}
    for y in range(2010, 2024):
        a, b = f"{y}-01-01", f"{y}-12-31" if y < 2023 else "2023-07-31"
        years[y] = [
            max(p["count"] for p in pages if p["a"] == a and p["b"] == b),
            sum(a <= r["stamp"][:10] <= b for r in rows.values()),
        ]
    tags = Counter()
    out = []
    for r in rows.values():
        k = classify(r["code"], r["title"])
        tags[k] += 1
        when = effective(r)
        if k not in ("market", "exclude") and date.fromisoformat(when) <= date(
            2023, 7, 31
        ):
            out.append(
                {
                    **r,
                    "date": when,
                    "kind": k,
                    "grid": bool(re.search(GRID, clean(r["title"]))),
                }
            )
    return sorted(out, key=lambda r: (r["date"], r["id"])), {
        "years": years,
        "distinct": len(rows),
        "pages": len(pages),
        "counts": tags,
    }
