"""Classify abnormal trading disclosures in CNINFO titles."""

import gzip
import json
import re
import unicodedata
from collections import Counter
from datetime import date
from pathlib import Path

import pandas as pd
from fetch342 import KEYS

HERE = Path(__file__).resolve().parent


def tag(code, title):
    if not re.fullmatch("(00|30|60|68)[0-9]{4}", code):
        return "market"
    s = re.sub(r"[\s《》]", "", unicodedata.normalize("NFKC", title)).upper()
    if not all(w in s for w in ["股票", "异常波动", "公告"]):
        return "words"
    if re.search(
        "更正|补充|修订|修正|撤销|取消|致歉|函|回复|答复|说明会|意见|董事会决议|核查结果|核查情况|核查报告|停牌|复牌|重组|可转债|债券|股东|控制人|未构成|不构成|实施完毕|优先股",
        s,
    ):
        return "exclude"
    return "notice"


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
        if k == "notice":
            rows.append({**r, "date": d, "label": k})
    return pd.DataFrame(rows), {"counts": counts, "unique": len(docs), "tags": tags}


def events(raw, cal):
    z = raw.copy()
    z["date"] = pd.to_datetime(z.date)
    z["t"] = cal.searchsorted(z.date)
    z["day"] = cal[z.t]
    z = z.sort_values(["day", "code", "id"])
    z = z.drop_duplicates(["t", "code"]).reset_index(drop=True)
    z["since"] = z.groupby("code").t.diff()
    return z
