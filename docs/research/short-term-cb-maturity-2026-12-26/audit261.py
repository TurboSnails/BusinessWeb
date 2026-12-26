"""Independent PDF reader for source fields used by trade and risk decisions."""

import re
import unicodedata
from functools import lru_cache

from pypdf import PdfReader

from fetch261 import CACHE, DS, IX, load, save


@lru_cache(None)
def raw(uid):
    doc = PdfReader(CACHE / (uid + ".pdf"))
    text = "".join(
        re.sub(r"^\s*\d+\s*/\s*\d+\s*\n", "", p.extract_text()) for p in doc.pages
    )
    return re.sub(r"\s+", "", unicodedata.normalize("NFKC", text))


def has_number(t, n):
    return float(n) in [
        float(s) for s in re.findall(r"(?<![\d.])1[0-2]\d(?:[.]\d+)?(?=元|%|人民币)", t)
    ]


def has_date(t, d):
    y, m, a = map(int, d.split("-"))
    return bool(re.search(rf"{y}年0?{m}月0?{a}日", t))


def main():
    out = []
    for r in load("terms.csv"):
        if r["status"] not in ("ok", "public_risk"):
            continue
        a = raw(r["time_id"])
        b = raw(r["price_id"])
        extra = raw(r["tax_id"]) if r["tax_id"] else ""
        flags = [
            (r["code"] in a or r["name"] in a) and (r["code"] in b or r["name"] in b),
            has_date(a, r["last"])
            or (has_date(a, DS[IX[r["last"]] + 1]) and "停止交易" in a),
            has_number(b, r["gross"]),
            not extra or (has_number(extra, r["personal"]) and "个人" in extra),
            not r["risk"] or bool(re.search("无法|不能|存在兑付风险", raw(r["risk"]))),
        ]
        out.append(
            {
                "code": r["code"],
                "lead": r["lead"],
                "time_id": r["time_id"],
                "price_id": r["price_id"],
                "tax_id": r["tax_id"],
                "flags": "".join(str(int(x)) for x in flags),
            }
        )
        if not all(flags):
            print(out[-1], flush=True)
    print("records", len(out), "files", raw.cache_info().currsize)
    save("audit.csv", out)


if __name__ == "__main__":
    main()
