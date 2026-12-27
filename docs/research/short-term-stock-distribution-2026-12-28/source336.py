"""Classify CNINFO early distribution announcements."""

import gzip
import json
import re
import unicodedata
from collections import Counter
from datetime import date
from pathlib import Path

from fetch336 import KEYS

HERE = Path(__file__).resolve().parent


def tag(code, title):
    if not re.fullmatch("(00|30|60|68)[0-9]{4}", code):
        return "market"
    s = re.sub(r"[\s《》]", "", unicodedata.normalize("NFKC", title)).upper()
    if (
        "公告" not in s
        or not re.search("分红|利润分配|转增|高送转|高比例送转", s)
        or not re.search("提议|预披露|提案|建议", s)
    ):
        return "words"
    if re.search(
        "更正|补充|澄清|问询|回复|撤销|法律意见|风险提示|调整|变更|终止|取消|实施|进展|说明会|董事会决议|意见|核查|减持|子公司|否认|不进行|不分配",
        s,
    ):
        return "exclude"
    return "preview"


def titles():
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
        if k == "preview":
            rows.append({**r, "date": d, "kind": k})
    return rows, {"counts": counts, "unique": len(docs), "tags": tags}


def source():
    import pandas as pd

    rows, stats = titles()
    labels = json.loads((HERE / "labels.json").read_text())
    assert set(labels) == {r["id"] for r in rows}
    stats["classification"] = Counter(a["label"] for a in labels.values())
    out = []
    for r in rows:
        q = labels[r["id"]]
        if q["label"] in ("PC", "PN", "LN"):
            out.append(
                dict(
                    r,
                    label=q["label"],
                    shares=sum(q["transfer"] + q["gift"]),
                    cash10=sum(q["cash"]),
                )
            )
    return pd.DataFrame(out), stats


def events(raw, cal):
    import pandas as pd

    z = raw.copy()
    z["date"] = pd.to_datetime(z.date)
    z["t"] = cal.searchsorted(z.date)
    z["day"] = cal[z.t]
    z = z.sort_values(["day", "code", "id"])
    z["mixed"] = z.duplicated(["t", "code"], keep=False)
    z["kind"] = z.label
    z.loc[z.mixed, "kind"] = "mixed"
    return z.drop_duplicates(["t", "code"]).reset_index(drop=True)
