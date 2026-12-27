"""Classify only explicit public title language. Mixed titles never enter a rule."""

import gzip
import json
import re
import unicodedata
from collections import Counter
from datetime import date
from pathlib import Path

import pandas as pd

HERE = Path(__file__).resolve().parent
ROLES = {"F": r"财务总监|财务负责人", "C": r"(?<!副)董事长", "S": r"董事会秘书"}


def tag(code, title):
    if not re.fullmatch("(00|30|60|68)[0-9]{4}", code):
        return "market"
    s = re.sub(r"[\s《》]", "", unicodedata.normalize("NFKC", title))
    if "公告" not in s or "辞职" not in s:
        return "words"
    if re.search(
        "补充|修订|更正|澄清|独立意见|问询|回复|取消|撤回|撤销|子公司|参股|分公司|监事会主席辞职|未辞职|拟辞职|风险提示",
        s,
    ):
        return "exclude"
    before, after = s.split("辞职", 1)
    roles = [k for k, x in ROLES.items() if re.search("(?:" + x + ").{0,12}$", before)]
    if len(roles) != 1 or "辞职" in after:
        return "ambiguous"
    k = roles[0]
    appointment = re.search(
        "(?:聘任|聘请|选举|选任|新任|补选).{0,8}(?:" + ROLES[k] + ")", after
    )
    return k + (
        "Y" if appointment and not re.search("代行|暂代|代理|拟聘|拟选", after) else "N"
    )


def source():
    counts, docs = {}, {}
    for name in ["finance", "manager", "chair", "secretary"]:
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
        if k in ("FY", "FN", "CY", "CN", "SY", "SN"):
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
