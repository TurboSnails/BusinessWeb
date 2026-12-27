"""Classify explicit A-share private placement terminations and CSRC approvals."""

import gzip
import json
import re
import unicodedata
from collections import Counter
from datetime import date
from pathlib import Path

import pandas as pd
from fetch332 import KEYS

HERE = Path(__file__).resolve().parent

ISSUE = r"(?:非公开发行|向特定对象发行)(?:人民币)?(?:A股?)?股(?:票|份)"


def tag(code, title):
    if not re.fullmatch("(00|30|60|68)[0-9]{4}", code):
        return "market"
    s = re.sub(r"[\s《》]", "", unicodedata.normalize("NFKC", title)).upper()
    if "公告" not in s or not re.search(ISSUE, s):
        return "words"
    if re.search(
        "更正|补充公告|澄清|独立意见|问询|回复|撤销|子公司|参股|分公司|可转|债券|优先股|购买资产|重大资产|配套|募投|募资项目|募集资金投资项目|结项|限售|延期|到期|失效|未获|不予|暂缓|重新|员工持股|认购非公开|股票认购|股份认购协议的签署|风险提示|拟终止|申请终止审查|终止审核|终止审查|终止注册|核准文件有效期|终止筹划|上市保荐",
        s,
    ):
        return "exclude"
    stop = bool(
        re.search(
            "终止(?:实施|本次|公司|本公司|原|[0-9]{4}年度?|以简易程序|办理|本年度|推进|有关|本次公司)*"
            + ISSUE,
            s,
        )
    )
    permit = bool(re.search("核准(?:批复|批文)|(?:获得|获|收到).{0,25}核准", s))
    consent = bool(re.search("同意.{0,28}注册|注册批复", s))
    if stop and not (permit or consent):
        return "TW" if "撤回" in s else "TN"
    if (
        "终止" not in s
        and "撤回" not in s
        and re.search("证监会|证券监督管理委员会", s)
        and (permit != consent)
    ):
        return "AC" if permit else "AR"
    return "other"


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
        if k in ("TW", "TN", "AC", "AR"):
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
