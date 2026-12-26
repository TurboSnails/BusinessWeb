"""Extract dated fields only. No prices, later notices or other stocks required."""

import hashlib
import re
import unicodedata
from datetime import date

import pandas as pd

from pdf246 import CACHE, HERE, sources

DT = r"(20[01-3]\d)年(\d{1,2})月(\d{1,2})日"


def dates(t, pat):
    out = []
    for m in re.finditer(pat, t):
        try:
            out.append(str(date(*map(int, m.groups()))))
        except ValueError:
            pass
    return sorted(set(out))


def extract(t):
    t = unicodedata.normalize("NFKC", t).replace(",", "")
    end = dates(
        t,
        r"(?:最后(?:一个)?转股(?:日期|日|时间)|转股截止(?:日期|日|时间)|最后可转股日)(?:为|是|系|即|[:(])+?"
        + DT,
    )
    reg = dates(t, r"赎回(?:债权)?登记日(?:期)?(?:为|是|系|即|[:(]){0,4}" + DT)
    before = dates(t, r"赎回日前(?:一|1)(?:个)?交易日(?:即|为|[:(]){0,3}" + DT)
    stop = dates(
        t,
        r"(?:停止交易和转股|停止转股|赎回日、停止交易和转股)日(?:期)?(?:为|是|即|[:(]){0,3}"
        + DT,
    )
    if "停止交易和转股" in t or "赎回日前一交易日" in t or "停止转股" in t:
        stop += dates(t, r"赎回日(?:期)?(?:为|是|即|[:(]){1,3}" + DT)

    def nums(pattern):
        return sorted({int(v) for v in re.findall(pattern, t)})

    count = nums(
        r"赎回(?:的)?(?:可转债|债券)?(?:数量|张数)(?:为|:|合计|共计|是|共|计){0,4}(\d+)(?:[.]0+)?张"
    )
    if not count:
        count = nums(r"赎回(?:的)?(?:债券)?数量[^。;]{0,22}?[(](\d+)(?:[.]0+)?[)]?张")
    if not count:
        count = nums(
            r"(?:尚有|仍有|剩余|尚余|共有)(\d+)(?:[.]0+)?张[^。;]{0,16}?未转股"
        )
    if not count:
        yuan = nums(r"赎回(?:可转债)?数量(?:为|:)(?:人民币)?(\d+)(?:[.]0+)?元")
        count = [x // 100 for x in yuan if x % 100 == 0]
    code = sorted(
        set(re.findall(r"(?:转债|债券|可转债)(?:交易)?代码[:为]?(1[12]\d{4})(?!\d)", t))
    )
    return {
        "last": end,
        "reg": reg,
        "prior": before,
        "stop": sorted(set(stop)),
        "count": count,
        "bond": code,
    }


def parse(v):
    raw = CACHE / (v["id"] + ".txt")
    file = CACHE / v["path"].split("/")[-1].lower()
    t = raw.read_text() if raw.exists() else ""
    return {
        **v,
        "chars": len(t),
        "sha256": hashlib.sha256(file.read_bytes()).hexdigest()
        if file.exists()
        else "",
        **{k: " ".join(map(str, w)) for k, w in extract(t).items()},
    }


def records():
    return pd.DataFrame([parse(v) for v in sources()])


if __name__ == "__main__":
    a = records()
    assert a.sha256.ne("").all()
    a.to_csv(HERE / "fields.csv", index=False)
    from fetch246 import f

    amendments = {
        v["id"]: parse(v)
        for file in sorted(HERE.glob("change*.json.gz"))
        for seg in f.read(file)
        for v in seg["rows"]
        if (CACHE / (v["id"] + ".txt")).exists()
    }
    assert amendments["1207289534"]["reg"] == "2020-02-06 2020-02-07"
    pd.DataFrame(amendments.values()).to_csv(HERE / "amendments.csv", index=False)
