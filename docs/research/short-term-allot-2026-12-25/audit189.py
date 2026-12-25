"""Source audit only. This module never chooses a position or alters a price."""

import hashlib
import re

from allot189 import D, bonds, read, save
from pdf189 import CACHE, extract, match, sample


def dates(s, prefix=""):
    return {
        f"{y}-{int(m):02}-{int(d):02}"
        for y, m, d in re.findall(prefix + r"(20\d{2})年(\d{1,2})月(\d{1,2})日", s)
    }


def terms(s, d, sub, amount):
    direct = {D(x) for x in re.findall(r"每股.{0,8}?(\d+\.\d+)元", s)}
    lots = {D(x) * 1000 for x in re.findall(r"每股.{0,8}?(\d+\.\d+)手", s)}
    v = D(str(amount))
    return {
        "record": d in dates(s, "股权登记日.{0,20}?"),
        "subscribe": sub in dates(s),
        "amount_unit": "yuan" if v in direct else "lot" if v in lots else None,
    }


def audit():
    found = match(read("titles")["rows"] + read("supplement")["rows"])
    docs = {}
    for e in sample():
        k = e["SECURITY_CODE"]
        d = e["SECURITY_START_DATE"][:10]
        sub = e["PUBLIC_START_DATE"][:10]
        r = found.get(k)
        if not r:
            docs[k] = {"verified": False}
            continue
        check = terms(extract(r), d, sub, e["FIRST_PER_PREPLACING"])
        before = r["date"] < d
        docs[k] = dict(
            **r,
            **check,
            sha256=hashlib.sha256((CACHE / (r["id"] + ".pdf")).read_bytes()).hexdigest(),
            before=before,
            verified=before and all(check.values()),
        )
    assert len(docs) == 94
    print("not verified", [(k, v) for k, v in docs.items() if not v["verified"]])
    save("documents", docs)
    q = bonds([r for r in read("issues")["rows"] if not r["SECURITY_CODE"].startswith("404")])
    cal = read("events")["days"]
    assert all(cal[cal.index(d) + 1] == t for (d, _), (t, _) in q.values())
    alt = read("sina")
    assert set(alt) == set(docs) | {"111003", "113646", "127012", "127026"}
    rows = {}
    for k, raw in alt.items():
        for d, p in q[k]:
            val, vol = raw["prices"].get(d, (None, None))
            rows[k + "_" + d] = {
                "base": p,
                "other": val,
                "volume": vol,
                "match": bool(val == p and vol and vol > 0),
            }
    print(len(rows), "prices", [(k, r) for k, r in rows.items() if not r["match"]][:12])
    save("crosscheck", rows)


if __name__ == "__main__":
    audit()
