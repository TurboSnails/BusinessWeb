"""Title-only selection, before price access. Mixed grants never enter controls."""

import gzip
import json
import re
import unicodedata
from collections import Counter
from datetime import date
from pathlib import Path

import pandas as pd

HERE = Path(__file__).resolve().parent
KINDS = "ROP"
KEYS = {"stock": "授予限制性股票", "option": "授予股票期权"}
EXCLUDE = "登记|结果|完成|上市|名单|调整|董事会决议|董事会会议|律师|法律|监事|核查|意见|审核|独立董事|顾问|归属|行权|解除|回购|注销|解锁|作废|暂缓|修订|更正|澄清|补充|变更|撤销|不予|取消|终止|放弃|未授予|尚未|延迟|延期|预案|草案|提示|拟|失效|实施情况|问询|回复|公示|决议|资格|到期|未获|部分失效|核实|已授予|已获授|不再|暂停|中止|报告|失败|原因|不授予|无法|未能|进展|条件未成就"


CORRECTION = "不实施|处置|不进行|不向|暂不|未予|未实施|未向|撤回|收回|未成就"


def tag(code, title, *, initial=False):
    if not re.fullmatch("(00|30|60|68)[0-9]{4}", code):
        return "market"
    s = re.sub(r"[\s《》]", "", unicodedata.normalize("NFKC", title))
    if (
        "公告" not in s
        or re.search(EXCLUDE, s)
        or (not initial and re.search(CORRECTION, s))
    ):
        return "exclude"
    if not re.search(
        "向.{1,60}授予|授予.{0,14}(限制性股票|股票期权|权益)|授予的?公告$", s
    ):
        return "other"
    r = "限制性股票" in s
    o = "股票期权" in s
    if r and o:
        return "mixed"
    if not (r or o):
        return "other"
    if "预留" in s:
        return "P"
    return "R" if r else "O"


def source():
    docs = {}
    counts = {}
    for k in KEYS:
        pages = json.loads(gzip.decompress((HERE / (k + ".json.gz")).read_bytes()))
        for y in range(2010, 2024):
            part = [p for p in pages if p["a"][:4] == str(y)]
            rows = [r for p in part for r in p["rows"]]
            n = len({r["id"] for r in rows})
            counts[k + str(y)] = [part[0]["count"], n]
            for r in rows:
                assert docs.setdefault(r["id"], r) == r
    tags = Counter()
    out = []
    for r in docs.values():
        d = max(
            r["stamp"][:10], date.fromisoformat(r["path"].split("/")[1]).isoformat()
        )
        kind = tag(r["code"], r["title"], initial=True) if d <= "2023-07-31" else "late"
        tags[kind] += 1
        if kind in [*KINDS, "mixed"]:
            out.append(
                dict(
                    **r,
                    date=d,
                    kind=kind,
                    rejected=tag(r["code"], r["title"]) == "exclude",
                )
            )
    return pd.DataFrame(out), {"unique": len(docs), "counts": counts, "tags": tags}


def events(z, cal):
    z = z.copy()
    z["date"] = pd.to_datetime(z.date)
    z["t"] = cal.searchsorted(z.date)
    z["day"] = cal[z.t]
    if "rejected" not in z:
        z["rejected"] = False
    z = z.sort_values(["code", "t", "kind", "rejected", "date", "id"]).drop_duplicates(
        ["code", "t", "kind"]
    )
    z["mixed"] = z.kind.eq("mixed") | z.duplicated(["code", "t"], keep=False)
    z = z.drop_duplicates(["code", "t"])
    return (
        z[z.day.between("2011-01-01", "2023-07-31")]
        .sort_values(["day", "code"])
        .reset_index(drop=True)
    )


if __name__ == "__main__":
    raw, s = source()
    print(s)
    print(raw.groupby([raw.date.str[:4], "kind"]).size().unstack())
