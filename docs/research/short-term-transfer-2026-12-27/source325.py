"""Direct stakes in the listed company. Screen only public titles first."""

import gzip
import json
import re
import unicodedata
from collections import Counter
from datetime import date
from pathlib import Path

import pandas as pd

HERE = Path(__file__).resolve().parent
EXCLUDE = "公开征集|拟征集|征集受让|减持计划|拟减持|更正|补充|修订|澄清|问询|回复|意见|核查|提示风险|风险提示|终止|取消|解除|撤销|不再推进|未能|诉讼|仲裁|纠纷|延期|调整|无偿|同一|内部|间接|框架|意向|子公司|参股|债权|资产|收购报告"


def tag(code, title):
    if not re.fullmatch("(00|30|60|68)[0-9]{4}", code):
        return "market"
    s = re.sub(r"[\s《》]", "", unicodedata.normalize("NFKC", title))
    if (
        not re.search("控股股东|实际控制人|控制权", s)
        or not re.search("协议转让|股份转让协议", s)
        or "股份" not in s
        or "公告" not in s
    ):
        return "words"
    if re.search(EXCLUDE, s):
        return "excluded"
    if "过户" in s:
        return (
            "C"
            if re.search("完成|办理完毕|登记完毕|过户完毕", s)
            and not re.search("尚未|未完成|拟办理", s)
            else "unclear"
        )
    if re.search(
        "进展|进度|获批|批复|批准|审议|确认书|所确认|批示|履行|完成|豁免|股权转让", s
    ):
        return "progress"
    return "S" if "协议转让" in s or re.search("签订|签署|签定|达成", s) else "unclear"


def source():
    docs = {}
    counts = {}
    for p in json.loads(gzip.decompress((HERE / "transfer.json.gz").read_bytes())):
        y = p["a"][:4]
        counts.setdefault(y, [p["count"], set()])
        for r in p["rows"]:
            counts[y][1].add(r["id"])
            assert docs.setdefault(r["id"], r) == r
    rows = []
    tags = Counter()
    for r in docs.values():
        d = max(
            r["stamp"][:10], date.fromisoformat(r["path"].split("/")[1]).isoformat()
        )
        label = tag(r["code"], r["title"]) if d <= "2023-07-31" else "late"
        tags[label] += 1
        if label in ("S", "C"):
            rows.append({**r, "date": d, "label": label})
    return pd.DataFrame(rows), {
        "counts": {y: [n, len(ids)] for y, (n, ids) in counts.items()},
        "unique": len(docs),
        "tags": tags,
    }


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


def prices(s, code):
    """One explicit price only. Do not impute price from the gross payment."""
    if code not in s or "转让" not in s:
        return []
    number = r"(?<![0-9.])([0-9]{1,3}(?:\.[0-9]{1,5})?)元"
    patterns = [
        number + r"(?:/股|每股)",
        r"每股(?:的)?(?:股份)?(?:转让|受让|交易|协议转让)?(?:的)?(?:价款|价格|单价|对价|价)?(?:确定|约定|定)?(?:为|是|:)?(?:人民币)?"
        + number,
        r"(?:转让|受让)(?:的)?(?:价格|单价|价)(?:确定|约定)?(?:为|是|:)?(?:人民币)?"
        + number
        + r"(?:/股|每股)",
    ]
    candidates = set()
    for pat in patterns:
        for m in re.finditer(pat, s):
            before = s[max(0, m.start(1) - 25) : m.start(1)]
            near = s[max(0, m.start() - 65) : m.end() + 55]
            if re.search(
                r"不低于|不超过|不得低于|不少于|区间|最低|收盘价(?:为|是|:|人民币|为人民币)?$|发行价|认购价|均价(?:为|是|:)?$|底价|上限|下限",
                before,
            ):
                continue
            if "转让" not in near and "受让" not in near:
                continue
            if float(m[1]) > 0:
                candidates.add(float(m[1]))
    return sorted(candidates)
