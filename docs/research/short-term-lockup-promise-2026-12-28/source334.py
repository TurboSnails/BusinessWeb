"""Classify announced no-sale commitments and extra share lockups."""

import gzip
import json
import re
import unicodedata
from collections import Counter
from datetime import date
from pathlib import Path

import pandas as pd
from fetch334 import KEYS

HERE = Path(__file__).resolve().parent


def tag(code, title):
    if not re.fullmatch("(00|30|60|68)[0-9]{4}", code):
        return "market"
    s = re.sub(r"[\s《》]", "", unicodedata.normalize("NFKC", title)).upper()
    if "公告" not in s or not re.search(
        "股东|控股|实控|实际控制|一致行动|董事|监事|董监高|高级管理|高管|管理层|持股|持有|所持",
        s,
    ):
        return "words"
    if re.search(
        "更正|补充公告|澄清|问询|回复|撤销|法律意见|豁免|到期|届满|期满|履行完毕|完成|大宗交易|解除|上市流通|违反|违规|违背|未履行|变更|终止|取消|进展|结果|实施情况|异常波动|非公开发行|向特定对象|首次公开|发行对象|认购|可转|债券|配套|重组|员工持股|激励|增持|回购|子公司|参股公司|倡议|拟减持|延期履行|上市前|减持计划",
        s,
    ):
        return "exclude"
    promise = "不减持" in s and "承诺" in s
    lock = bool(
        re.search("自愿.{0,9}(?:锁定|延长.{0,10}限售)|追加.{0,8}(?:锁定|限售)", s)
    )
    if promise == lock:
        return "both" if promise else "other"
    return ("P" if promise else "L") + (
        "C" if re.search("控股股东|实控人|实际控制人", s) else "N"
    )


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
        if k in ("PC", "PN", "LC", "LN"):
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
