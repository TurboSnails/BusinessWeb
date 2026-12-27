"""Fixed title categories. A pledge is not a purchase."""

import gzip
import json
import re
import unicodedata
from collections import Counter
from datetime import date
from pathlib import Path

import pandas as pd

HERE = Path(__file__).resolve().parent


def tag(code, title):
    s = re.sub(r"\s", "", unicodedata.normalize("NFKC", title))
    if not re.fullmatch(r"(00|30|60|68)[0-9]{4}", code):
        return "market"
    if re.search(
        "更正|修正|修订|澄清|取消|撤销|意见|核查|问询|回复|补充公告|补充说明|债券|可交换|担保|子公司|拟|B股|H股|计划|被动减持|违约|强制平仓|质押式回购交易业务",
        s,
    ):
        return "exclude"
    if not re.search(
        "股东|控制人|实控人|一致行动人|持股|董监高|董事|监事|高级管理人员", s
    ):
        return "holder"
    b = "补充质押" in s
    r = "解除" in s and bool(re.search("再(?:次)?质押|重新质押", s))
    if b and r:
        return "mixed"
    return "B" if b else "R" if r else "words"


def source():
    docs = {}
    counts = {}
    for fn in ["supplement", "repledge"]:
        pages = json.loads(gzip.decompress((HERE / (fn + ".json.gz")).read_bytes()))
        for y in range(2010, 2024):
            group = [p for p in pages if p["a"].startswith(str(y))]
            ids = {r["id"] for p in group for r in p["rows"]}
            counts[f"{fn}{y}"] = [group[0]["count"], len(ids)]
            assert group[0]["count"] == len(ids)
            for p in group:
                for r in p["rows"]:
                    if r["id"] in docs:
                        assert docs[r["id"]] == r
                    docs[r["id"]] = r
    rows = []
    tags = Counter()
    for r in docs.values():
        kind = tag(r["code"], r["title"])
        d = max(
            r["stamp"][:10], date.fromisoformat(r["path"].split("/")[1]).isoformat()
        )
        if d > "2023-07-31":
            kind = "late"
        tags[kind] += 1
        if kind in ["B", "R"]:
            rows.append(dict(**r, date=d, kind=kind))
    return pd.DataFrame(rows), {"unique": len(docs), "counts": counts, "tags": tags}


def events(z, cal):
    z = z.copy()
    z["date"] = pd.to_datetime(z.date)
    z["t"] = cal.searchsorted(z.date)
    z["day"] = cal[z.t]
    z = z.sort_values(["code", "t", "kind", "date", "id"])
    # Compute repeat on all distinct dates by category before selecting the representative.
    z = z.drop_duplicates(["code", "t", "kind"])
    z["gapDays"] = z.groupby(["code", "kind"]).day.diff().dt.days
    z["repeat"] = z.gapDays.between(1, 60)
    z = z.drop_duplicates(["code", "t"])
    return z[z.day >= "2011-01-01"].sort_values(["day", "code"]).reset_index(drop=True)


if __name__ == "__main__":
    z, s = source()
    print(s)
    print(z.groupby(["kind", z.date.str[:4]]).size())
