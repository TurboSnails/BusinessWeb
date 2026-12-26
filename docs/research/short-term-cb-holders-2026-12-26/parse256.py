"""Extract the tenth-largest balance and only the target fund's own position."""

import json
import re
import unicodedata
from collections import Counter

from fetch256 import save
from tables256 import CACHE, sources

TITLE = r"前(?:十|10)(?:名|位|大)(?:A股)?(?:可转换公司债券|可转换债券|债券|转债|可转债|可转换公司债|可转债债券)持有"
FUND = "博时中证可转债及可交换债券交易型开放式指数证券投资基金"


def squash(text):
    return re.sub(r"\s+", "", unicodedata.normalize("NFKC", text))


def raw(key):
    return json.loads((CACHE / (key + ".pages")).read_bytes())


def findtable(z):
    parts = []
    for page, t in z["pages"].items():
        clean = unicodedata.normalize("NFKC", re.sub(r"[^\S\n]+", " ", t))
        whole = squash(clean)
        for match in re.finditer(TITLE, whole):
            start = [p.start() for p in re.finditer(r"\S", clean)][match.start()]
            nxt = z["pages"].get(str(int(page) + 1), "")
            parts.append(
                (
                    page,
                    clean[:start],
                    clean[start:] + "\n" + unicodedata.normalize("NFKC", nxt),
                )
            )
    return parts


def data(t):
    header = squash(t)[:110]
    unit = re.search(
        r"(?:(?:数量|金额|份额|持有量|面额|余额|数)(?:\(单位:|\(|:)|单位:)(张|元|万元|手)",
        header,
    )
    t = re.sub(r"(\d,\d{3}) +(\d+,\d{3},\d{3}\.\d+)", r"\1\n\2", t)
    lines = [line.strip() for line in t.splitlines() if line.strip()]
    nums = []
    for i, line in enumerate(lines):
        if not re.fullmatch(r"[\d,]+(?:\.00)?", line):
            continue
        n = int(float(line.replace(",", "")))
        if n < 500:
            continue
        if not re.search(
            r"^[\d.]+%?$", lines[i + 1].replace(",", "") if i + 1 < len(lines) else ""
        ):
            continue
        pair = lines[i + 1].replace(",", "")
        if float(pair.strip("%")) >= 100:
            if i + 2 >= len(lines) or not re.fullmatch(r"\d+(?:\.\d+)?%", lines[i + 2]):
                continue
            if nums and nums[-1][0] == i - 1:
                continue
            pair = lines[i + 2]
        elif nums and nums[-1][0] == i - 1:
            continue
        nums.append((i, n, float(pair.strip("%"))))
        if len(nums) == 10:
            break
    return unit[1] if unit else "", nums, lines


def parse(r):
    z = raw(r["id"])
    tables = findtable(z)
    out = dict(
        **r,
        sha256=z["sha256"],
        page="",
        unit="",
        count=0,
        threshold="",
        fund="",
        rank="",
        reason="table",
    )
    if len(tables) > 1 and len({p[0] for p in tables}) == 1 and r["kind"] == "issue":
        tables = tables[-1:]
    if len(tables) > 1:
        named = [
            p
            for p in tables
            if r["code"] in squash(p[1])[-500:] or r["name"] in squash(p[1])[-500:]
        ]
        if len(named) == 1:
            tables = named
    if len(tables) != 1:
        return out
    page, _, t = tables[0]
    if r["id"] == "1207931913":
        t = t.replace("10.658,554", "10,658,554")
    if r["id"] == "1210293319":
        t = t[t.index("特发转2") :]
    unit, nums, lines = data(t)
    # Face amounts are printed under a quantity label in five listing notices.
    if r["id"] in {
        "1208940444",
        "1211837058",
        "1215344448",
        "1215407799",
        "1218605596",
    }:
        assert unit == "张"
        unit = "元"

    out.update(page=page, unit=unit, count=len(nums))
    if not unit:
        out["reason"] = "unit"
        return out
    if len(nums) != 10:
        out["reason"] = "count"
        return out
    ratio = {"元": 0.01, "张": 1, "万元": 100, "手": 10}[unit]
    # Two names continue below the next page header, after this row's amounts.
    split = {
        "1225075658": ("博时中", "85"),
        "1225490755": ("博时中证可转债及可交", "39"),
    }.get(r["id"])
    if split:
        prefix, page_no = split
        assert prefix + "其他" in squash(t)
        assert "报告全文" + page_no + FUND[len(prefix) :] in squash(t)
    found = []
    previous = 0
    quantities = []
    base = []
    for j, (i, n, pct) in enumerate(nums):
        holder = squash("".join(lines[previous:i]))
        if (FUND in holder or (split and split[0] in holder)) and "联接" not in holder:
            found.append(j)
        elif "博时中证可转债" in holder:
            out["reason"] = "fund"
            return out
        previous = i + 1
        quantities.append(n * ratio)
        if pct > 0:
            base.append(n / pct * 100)
    if (
        not base
        or max(base) > min(base) * 1.18
        or any(x != int(x) for x in quantities)
        or quantities != sorted(quantities, reverse=True)
    ):
        out["reason"] = "ratio"
        return out
    if len(found) > 1:
        out["reason"] = "fund"
        return out
    out.update(
        threshold=int(quantities[-1]),
        fund=int(quantities[found[0]]) if found else "",
        rank=found[0] + 1 if found else "",
        reason="ok",
    )
    return out


if __name__ == "__main__":
    data_rows = [parse(r) for r in sources()]
    save("auto.csv", data_rows)
    print(len(data_rows), Counter(r["reason"] for r in data_rows))
    print(
        " ".join(
            r["id"] + "-" + r["reason"] + "-" + str(r["count"])
            for r in data_rows
            if r["reason"] != "ok"
        )[:780]
    )
