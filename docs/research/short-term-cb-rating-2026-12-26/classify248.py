"""Rebuild bond-level rating directions from individual result announcements."""

import csv
import re
import unicodedata
from collections import Counter, defaultdict
from hashlib import sha256

from pdf248 import CACHE, HERE, candidates, f

# isort: split
from bisect import bisect_right

from events209 import DS

from timing248 import day

SCALE = [
    "AAA",
    "AA+",
    "AA",
    "AA-",
    "A+",
    "A",
    "A-",
    "BBB+",
    "BBB",
    "BBB-",
    "BB+",
    "BB",
    "BB-",
    "B+",
    "B",
    "B-",
    "CCC",
    "CC",
    "C",
    "D",
]
GRADE = r"(?<![A-Za-z])(?:AAA|AA|A|BBB|BB|B|CCC|CC|C|D)[+-]?(?![A-Z])"
OLD = "前次|上次|上年|上一年|上一次|上期|上一期|调整前|变更前|上年度|此前|本次评级前|下调前|上调前|原评级"
NEW = "本次|此次|调整后|变更后|本年度|上调后|下调后|本年"
DIRECT = {
    "U": "上调|调升|调高|提升至|提高至|上升至|上升为",
    "D": "下调|调降|调低|降低至|下降至|下滑至|降至|降为",
}
SAME = "未发生调整|未发生变化|未发生改变|无变化|没有变化|没有发生变化|未变化|未变动|未变更|未改变|无变动|没有变动|较.{0,7}不变|与.{0,10}一致|保持不变|维持不变|无调整|无改变|未作调整"
ANCHOR = "可转换公司债券|可转换债券|转债|债项|本期债券|该债券|本次债券|债券信用|债券评级|债券等级|本债券"
MARKS = OLD + "|" + NEW


def normalize(raw):
    text = unicodedata.normalize("NFKC", raw)
    return re.sub(r'[\s“”‘’"\'•●]', "", text.translate(str.maketrans("−—–﹣", "----")))


def direct(seg):
    return {k for k, s in DIRECT.items() if re.search(s, seg)}


def compare(a, b):
    x, y = SCALE.index(a), SCALE.index(b)
    return "N" if x == y else "D" if x < y else "U"


def hits(text):
    # Find a bond noun close to a grade, without crossing an issuer / outlook clause.
    rows = []
    for match in re.finditer(GRADE, text):
        start, end = match.span()
        grade = match[0]
        if grade not in SCALE or text[end : end + 1] in ["股", "类", "座", "区", "幢"]:
            continue
        prev = text[max(0, start - 40) : start]
        anchors = list(re.finditer(ANCHOR, prev))
        if not anchors:
            continue
        a = anchors[-1]
        tail = prev[a.end() :]
        if len(tail) > 24 or re.search(
            "主体|展望|公司信用|报告|评级机构|证券|。|;|股票|持有人|质押|担保|银行|股份|董事",
            tail,
        ):
            continue
        if not re.search(
            "评级|信用|等级|级别|维持|调整|调升|调降|上调|下调|债项|调高|调低",
            prev[a.start() :],
        ) and not re.search("维持.{0,10}转债$", prev):
            continue
        pos = start - len(prev) + a.start()
        lead = text[max(0, pos - 55) : pos].split("。")[-1]
        head = re.split(r"[,;。:、]", lead)[-1]
        seg = head + prev[a.start() :] + grade
        if "主体" in head and "及" not in head and "和" not in head:
            head = ""
        named = head + prev[a.start() :]
        flags = re.findall(MARKS, named)
        label = "?"
        if flags:
            label = "prev" if re.fullmatch(OLD, flags[-1]) else "now"
        elif not re.search("评级机构|出具|委托", lead):
            tags = re.findall(MARKS, lead)
            if tags:
                label = "prev" if re.fullmatch(OLD, tags[-1]) else "now"
        dirs = direct(named)
        if dirs or re.search(
            r"(?:由|从)" + GRADE + r"(?:级)?(?:调整|变更|调为|调至)", tail
        ):
            label = "now"
        if re.search("(?:由|从|原为|原等级为)[:]*$", tail) and re.match(
            r"(级)?(上调|下调|调整|调升|调降|调高|调低|变更)", text[end : end + 8]
        ):
            label = "prev"
        keep = "维持" in named and not re.search(
            "维持.{0,6}展望|展望维持|维持.{0,6}主体", named
        )
        rows.append(
            {
                "pos": start,
                "grade": grade,
                "status": label,
                "same": keep,
                "dirs": dirs,
                "segment": seg,
            }
        )
    return rows


def classify(t):
    xs = hits(t)
    changes = set()
    prior = {x["grade"] for x in xs if x["status"] == "prev"}
    current = {x["grade"] for x in xs if x["status"] == "now"}
    all_grades = {x["grade"] for x in xs}
    evidence = []
    reason = []
    if not xs:
        return "", "", "", "no_bond_grade", ""
    for x in xs:
        if x["dirs"]:
            changes.update(x["dirs"])
            reason.append("verb")
        if x["same"] and x["status"] != "prev":
            changes.add("N")
            reason.append("maintain")
    if (
        len(prior) == 1
        and not current
        and xs[-1]["status"] == "?"
        and any(x["status"] == "prev" and x["pos"] < xs[-1]["pos"] for x in xs)
        and re.search(
            r"出具|本次|此次|跟踪评级结果",
            t[next(x["pos"] for x in xs if x["status"] == "prev") : xs[-1]["pos"]],
        )
    ):
        current = {xs[-1]["grade"]}
    if len(prior) == len(current) == 1:
        changes.add(compare(next(iter(prior)), next(iter(current))))
        reason.append("pair")
    if len(all_grades) == 1 and re.search(SAME, t) and not direct(t):
        changes.add("N")
        reason.append("stable")
    if len(all_grades) > 1 and changes == {"N"}:
        changes.add("?")
    if len(prior) > 1 or len(current) > 1:
        changes.add("?")
    if len(all_grades) == 1 and changes == {"N"}:
        current = all_grades
    result = next(iter(changes)) if len(changes) == 1 and "?" not in changes else ""
    if result and len(current) == 0:
        current = {xs[-1]["grade"]}
    for x in xs:
        evidence.append(str(x["pos"]) + ":" + x["grade"] + ":" + x["status"])
    return (
        result,
        ",".join(sorted(prior)),
        ",".join(sorted(current)),
        (
            "+".join(sorted(set(reason)))
            if result
            else "conflict"
            if changes
            else "no_direction"
        ),
        " ".join(evidence),
    )


def companies():
    issuers = defaultdict(dict)
    for s in f.read(f.SNAP)["cb_list"]:
        k = s["SECURITY_CODE"]
        if s["LISTING_DATE"] and not k.startswith("404"):
            issuers[s["CONVERT_STOCK_CODE"]][k] = (
                s["SECURITY_NAME_ABBR"],
                s["LISTING_DATE"][:10],
            )
    return issuers


def identify(r, issuer, t):
    ids = [k for k in issuer if re.search(r"(?<!\d)" + k + r"(?!\d)", t)]
    named = [k for k, (name, _) in issuer.items() if name and name in r["title"] + t]
    # Same abbreviation can be reused for a new issue. The printed code disambiguates.
    if len(ids) == 1 and all(issuer[c][0] == issuer[ids[0]][0] for c in named):
        named = ids
    if len(ids) > 1 or len(named) > 1 or len(set(ids + named)) > 1:
        return "", "multiple"
    if not ids and not named:
        former = [
            c
            for c, (name, _) in issuer.items()
            if name.endswith("转退") and name[:-1] + "债" in t
        ]
        if len(former) == 1 and issuer[former[0]][1] <= r["day"]:
            return former[0], "former"
        return "", "unnamed"
    k = (ids + named)[0]
    if issuer[k][1] > r["day"]:
        return "", "prelisting"
    return k, "code" if ids else "name"


def classify_all(preview=False):
    issuers = companies()
    results = []
    for v in candidates():
        txt = CACHE / (v["id"] + ".txt")
        r = dict(**v, day=day(v))
        r["entry"] = DS[bisect_right(DS, r["day"])]
        if not txt.exists():
            if not preview:
                raise FileNotFoundError(txt)
            continue
        t = normalize(txt.read_text())
        r["sha256"] = sha256(
            (CACHE / v["path"].split("/")[-1].lower()).read_bytes()
        ).hexdigest()
        r["code"], r["match"] = identify(r, issuers[r["stock"]], t)
        r["auto"], r["old"], r["new"], r["why"], r["offsets"] = classify(t)
        r["review"] = int(
            (not r["auto"] and bool(re.search("前次|上次|维持|调整", t)))
            or bool(direct(t))
            or r["auto"] in ["U", "D"]
            or r["why"] == "conflict"
            or len({x["grade"] for x in hits(t)}) > 1
            or bool(
                re.search("调整前|上调后|调整为|变更为|调整至|调至|调为|调减|变动为", t)
            )
        )
        results.append(r)
    return results


def save(target, rows):
    with target.open("w", newline="") as out:
        w = csv.DictWriter(out, list(rows[0]), lineterminator="\n")
        w.writeheader()
        w.writerows(rows)


if __name__ == "__main__":
    import sys

    preview = "--preview" in sys.argv
    data = classify_all(preview)
    print(
        len(data),
        Counter(r["auto"] for r in data),
        Counter(r["match"] for r in data),
        Counter(r["why"] for r in data),
        sum(r["review"] for r in data),
    )
    save(CACHE.parent / "partial.csv" if preview else HERE / "extracted.csv", data)
