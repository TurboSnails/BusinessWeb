"""Date and bond identification using only notice text and issuer metadata."""

import re
from collections import Counter
from datetime import date

from pdf306 import CACHE, HERE, pdf

# isort: split
from events209 import IX
from parse292 import BONDS

pdf.HERE = HERE
DATE = re.compile(r"(20\d{2})年(\d{1,2})月(\d{1,2})日")
PAUSE = r"(?:暂停|停止)转股|转股(?:连续)?停牌"
CAUSE = r"权益分派|利润分配|分红派息|派发现金红利"
# Manual checks of conflicting or non-standard schedule text, by disclosure.
OTHER = {
    "1214082441",
    "1215334868",
    "1215397520",
    "1224083486",
    "1224255900",
    "1224353370",
    "1224818222",
    "1225113291",
    "1225374473",
    "1225396263",
}
FIX = {
    "1222065472": {"OUT": "", "reason": 1},  # 同日起暂停，恢复日取两者较晚者，未确定
    "1210442761": {"OUT": "2021-07-14"},
    "1210312542": {"OUT": "2021-06-28"},
    "1216790998": {"IN": "2023-05-12"},
    "1216842256": {"OUT": "2023-05-19"},
    "1216876101": {"OUT": ""},
    "1216884165": {"OUT": "2023-05-24"},
    "1219998247": {"OUT": "2024-05-10"},
    "1220271492": {"OUT": "2024-06-07"},
    "1223544832": {"OUT": ""},
    "1223587467": {"OUT": "2025-05-26", "reason": 1},
    "1223695177": {"OUT": "2025-05-29"},
    "1223826791": {"OUT": "2025-06-12"},
    "1225371195": {"IN": "2026-06-17"},
    "1206408736": {"OUT": "2019-07-05"},  # 凯发更正
    "1207857910": {"IN": "2020-05-26"},  # 北方提示栏，公告当日不能入场
}


def days(a, b):
    return (date.fromisoformat(a) - date.fromisoformat(b)).days


def dates(t, day):
    found = {"IN": set(), "OUT": set()}
    for m in DATE.finditer(t):
        try:
            d = str(date(*map(int, m.groups())))
        except ValueError:
            continue
        if not -7 <= days(d, day) <= 25:
            continue
        before = t[max(m.start() - 36, 0) : m.start()]
        after = t[m.end() : m.end() + 90]
        if re.search(
            r"恢复转股(?:的)?(?:日期|时间|起始日|日)?[:为自是(即]*$", before
        ) or re.match(
            r"(?:\(星期.\)|\([下本]?周.\))?[)日]*(?:\(本次.{0,28}交易日\))?[起将开始正式可市交易]*恢复转股(?!时间|日期|期间|日为|:)",
            after,
        ):
            found["OUT"].add(d)
        elif (
            re.search(
                r"(?:暂停转股|停止转股|转股停牌)(?:的)?(?:日期|时间|期间|起始日|日|期限|起止时间)?[:为自是(即]*$",
                before,
            )
            or (
                not re.search("转股起止.{0,5}$", before)
                and re.match(
                    r"(?:\(星期.\)|\([下本]?周.\))?[)日]*起?(?:至|到).{0,30}?(?:股权登记日|20\d\d年\d+月\d+日)",
                    after,
                )
            )
            or (
                re.search(r"(?:自|从|于|为|自即)$", before)
                and re.match(
                    r"(?:\(星期.\)|\([下本]?周.\))?[)日]*起.{0,55}?(?:暂停|停止)转股",
                    after,
                )
            )
        ):
            found["IN"].add(d)
    return {k: " ".join(sorted(v)) for k, v in found.items()}


def parse(r):
    path = CACHE / (r["id"] + ".txt")
    t = path.read_text() if path.exists() else ""
    codes = [
        k
        for k, v in BONDS.items()
        if v["CONVERT_STOCK_CODE"] == r["stock"]
        and v["LISTING_DATE"][:10] <= r["day"]
        and k in t[:600]
    ]
    if len(codes) > 1 and r["stock"] == "300057":
        codes = [k for k in codes if BONDS[k]["SECURITY_NAME_ABBR"] in r["title"]]
    if len(codes) > 1:
        assert r["stock"] in {"300040", "300655", "000876"}
    code = " ".join(sorted(codes))
    reason = bool(re.search(CAUSE, r["title"] + t.split("特此公告")[0][:2400]))
    if re.search("停止交易|即将停止|控制权|终止交易", r["title"]) or re.search(
        "赎回登记日|回售申报期", t[:420]
    ):
        reason = False
    z = dict(**r, code=code, reason=int(reason), **dates(t, r["day"]))
    if (
        re.search("预计.{0,6}恢复转股|恢复转股.{0,6}预计", t)
        and "恢复转股" not in r["title"]
    ):
        z["OUT"] = ""
    z.update(FIX.get(r["id"], {}))
    return z


def expand(data):
    return [dict(r, code=k) for r in data for k in r["code"].split() or [""]]


def windows(data):
    prior = {}
    seen = set()
    out = []
    correction = next((r["day"] for r in data if r["id"] == "1206408736"), "9999")
    for z in sorted(data, key=lambda z: (z["day"], z["id"])):
        code = z["code"]
        z.update(source="", decision="")
        if not code:
            z["decision"] = "identity"
            continue
        if z["id"] in OTHER or "停牌" in z["title"]:
            z["decision"] = "other"
            continue
        if z["reason"]:
            z["source"] = z["id"]
            if re.search(PAUSE, z["title"]) and z["IN"] in IX:
                prior[code] = z
        elif (
            "恢复转股" in z["title"]
            and code in prior
            and 0 <= days(z["day"], prior[code]["day"]) <= 30
        ):
            z["source"] = prior[code]["id"]
        else:
            z["decision"] = "other"
            continue
        for stage in ["IN", "OUT"]:
            d = z[stage]
            if stage == "IN" and not re.search(PAUSE, z["title"]):
                continue
            if not d and stage == "OUT" and "恢复转股" not in z["title"]:
                continue
            key = (stage, code, d)
            if d not in IX:
                status = "unclear"
            elif (
                code == "123014"
                and stage == "OUT"
                and d == "2019-07-04"
                and correction < d
            ):
                status = "corrected"
            elif d <= z["day"]:
                status = "late"
            elif d > "2026-10-31":
                status = "outside"
            elif key in seen:
                status = "duplicate"
            else:
                status = "ok"
                seen.add(key)
                out.append(
                    {
                        "id": z["id"] + "-" + code,
                        "code": code,
                        "stage": stage,
                        "entry": d,
                        "available": z["day"],
                        "source": z["source"],
                    }
                )
            z["decision"] += stage + "-" + status + " "
        z["decision"] = z["decision"].strip()
    return out


if __name__ == "__main__":
    data = expand([parse(r) for r in pdf.load("notices.csv")])
    out = windows(data)
    pdf.save("classified.csv", data)
    pdf.save("windows.csv", out)
    print(Counter(z["decision"] for z in data), Counter(r["stage"] for r in out))
