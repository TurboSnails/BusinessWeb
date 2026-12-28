"""Classify production milestones in CNINFO titles."""

import gzip
import json
import re
import unicodedata
from collections import Counter
from datetime import date
from pathlib import Path

import pandas as pd
from fetch339 import KEYS

HERE = Path(__file__).resolve().parent


def tag(code, title):
    if not re.fullmatch("(00|30|60|68)[0-9]{4}", code):
        return "market"
    s = re.sub(r"[\s《》]", "", unicodedata.normalize("NFKC", title)).upper()
    if "公告" not in s or not re.search("投产|试生产|试运行|复产|恢复生产", s):
        return "words"
    if re.search(
        "更正|补充|澄清|问询|回复|答复|核查|意见|提示风险|风险提示|延期|推迟|延迟|暂缓|延后|进展|申请|预计|即将|拟|计划|决定|获批|批准|批复|条件|验收|备案|许可证|获准|同意|具备|推介|未来|尚未|未能|未复产|未恢复|未投产|不能|无法|暂不|说明会|股东大会|董事会决议|撤销|终止|取消|异常波动|减持|风险警示|参股|联营|合营|合资|不确定|暂停|停产|停工|复产后|复产前|复产时间|复产安排|投产后|投产前|投产时间|投产安排|试生产后|结束试|通过试|完成试|恢复试|单机试|系统上线",
        s,
    ):
        return "exclude"
    trial = bool(re.search("试生产|试投产|试运行", s))
    prod = "投产" in s.replace("试投产", "")
    reopen = bool(re.search("复产|恢复生产", s))
    if sum((trial, prod, reopen)) != 1:
        return "mixed"
    if (
        trial
        and "试运行" in s
        and not re.search("项目|工程|装置|机组|生产线|工厂|产线|电站|生产基地", s)
    ):
        return "other"
    return "S" if trial else "P" if prod else "R"


def source():
    counts, docs = {}, {}
    for name in KEYS:
        years = {}
        for page in json.loads(
            gzip.decompress((HERE / (name + ".json.gz")).read_bytes())
        ):
            _n, ids = years.setdefault(page["a"][:4], (page["count"], set()))
            for r in page["rows"]:
                ids.add(r["id"])
                assert docs.setdefault(r["id"], r) == r
        counts[name] = {y: [n, len(ids)] for y, (n, ids) in years.items()}
    rows = []
    tags = Counter()
    for r in docs.values():
        d = max(
            r["stamp"][:10], date.fromisoformat(r["path"].split("/")[1]).isoformat()
        )
        k = tag(r["code"], r["title"]) if d <= "2023-07-31" else "late"
        tags[k] += 1
        if k in ("P", "S", "R"):
            rows.append({**r, "date": d, "label": k})
    return pd.DataFrame(rows), {"counts": counts, "unique": len(docs), "tags": tags}


def events(raw, cal):
    z = raw.copy()
    z["date"] = pd.to_datetime(z.date)
    z["t"] = cal.searchsorted(z.date)
    z["day"] = cal[z.t]
    z = z.sort_values(["day", "code", "id"])
    z["mixed"] = z.duplicated(["t", "code"], keep=False)
    z["kind"] = z.label
    z.loc[z.mixed, "kind"] = "mixed"
    return z.drop_duplicates(["t", "code"]).reset_index(drop=True)
