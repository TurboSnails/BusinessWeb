"""Extract announced windows; never use the trading tape to adjudicate dates."""

import re
from datetime import date

from fetch292 import CACHE

# isort: split
from events209 import IX, m, read


def get_bonds():
    return {
        r["SECURITY_CODE"]: r
        for r in read(m.SNAP)["cb_list"]
        if r["LISTING_DATE"] and not r["SECURITY_CODE"].startswith("404")
    }


BONDS = get_bonds()
RANGE = re.compile(
    r"回售(?:申报|申购|申请|登记|选择|实施)?(?:期|时间|日期|期限|区间|起止).{0,15}?(20\d\d)年(\d+)月(\d+)日?.{0,15}?(?:至|到|—+|[-~–]+)(?:(20\d\d)年)?(?:(\d+)月)?(\d+)日"
)
PRICE = re.compile(r"回售价(?:格)?.{0,13}?(9\d|1\d\d)(\.\d+)?元")


def parse(r):
    path = CACHE / (r["id"] + ".txt")
    t = path.read_text() if path.is_file() else ""
    options = [
        (k, v)
        for k, v in BONDS.items()
        if v["CONVERT_STOCK_CODE"] == r["stock"]
        and v["LISTING_DATE"][:10] <= r["day"]
        and (k in t[:500] or not v["DELIST_DATE"] or v["DELIST_DATE"][:10] >= r["day"])
        and (k in t[:500] or v["SECURITY_NAME_ABBR"] in t[:240])
    ]
    codes = [k for k, v in options if k in t[:500]] or [k for k, v in options]
    named = [k for k, v in options if v["SECURITY_NAME_ABBR"] in r["title"]]
    if len(named) == 1:
        codes = named
    spans = []
    for y, m1, d, y2, m2, d2 in RANGE.findall(t):
        try:
            a = str(date(int(y), int(m1), int(d)))
            b = str(date(int(y2 or y), int(m2 or m1), int(d2)))
        except ValueError:
            continue
        if (
            a in IX
            and b in IX
            and 0 <= IX[b] - IX[a] <= 12
            and abs((date.fromisoformat(a) - date.fromisoformat(r["day"])).days) <= 90
            and (a, b) not in spans
        ):
            spans.append((a, b))
    start, end = spans[0] if len(spans) == 1 else ("", "")
    prices = [float(a + b) for a, b in PRICE.findall(t)]
    return dict(
        **r,
        code=codes[0] if len(codes) == 1 else "",
        start=start,
        end=end,
        price=prices[0] if prices else "",
        spans=len(spans),
        amend=int(bool(re.search("更正|补充|修正|调整|延期", r["title"]))),
    )


def complete(z):
    return all(z[k] for k in ("start", "end", "price", "code"))
