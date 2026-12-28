"""Parse two ranges of attributable profit in CNY 10k. Do not infer from year-on-year adjectives."""

import gzip
import hashlib
import json
import re
import sys
from collections import Counter
from pathlib import Path

from docs348 import HERE, clean, titles

LABEL = (
    r"归属(?:于)?(?:本|上市|母)?公司(?:普通股)?(?:股东|所有者)(?:的)?净利润|归母净利润"
)
NUM = r"(?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)(?:\.[0-9]+)?"
RANGE = re.compile(
    rf"(?<![0-9,.%+\-])(?P<a>[+\-]?{NUM})(?:万(?:元)?)?(?:至|到|~|—|–|－|\-)(?P<b>[+\-]?{NUM})万元"
)
MARK = re.compile(
    "修正后(?:的)?(?:业绩|预计|本|预告)|本次修正(?:的)?(?:业绩|预计)|修正后的"
)
END = r"扣除非经常|扣非|基本每股|每股收益|营业收入|营业利润|利润总额|归属.*?权益|二、|三、|修正原因|业绩修正说明|。"


def ranges(block):
    hits = []
    for m in RANGE.finditer(block):
        a, b = (float(m[k].replace(",", "")) for k in ("a", "b"))
        head = block[max(0, m.start() - 16) : m.start()]
        if re.search(
            r"减少|增加|变动额|同比|增长|下降|上升|亏损额减少|较上年", head
        ) and not re.search("盈利|亏损|金额|利润|区间", head):
            continue
        if a * b < 0:
            continue
        if re.search(
            "同比减少|同比增加|减亏|减少亏损|增加亏损|亏损增加|亏损减少|缩小|扩大", head
        ):
            continue
        loss = bool(
            re.search(
                r"(?:亏损|亏|负)(?:[)】]|金额|约|区间|为|:|人民币|在|预计)*$", head
            )
        )
        if loss:
            a, b = -abs(a), -abs(b)
        if not 0 < max(abs(a), abs(b)) < 1e7:
            continue
        hits.append(sorted([a, b]))
    return hits


def section(text):
    m = re.search(LABEL, text)
    if not m:
        return []
    if re.search(r"扣除非经常|扣非", text[max(0, m.start() - 15) : m.start()]):
        return []
    line = re.split(END, text[m.end() : m.end() + 160], maxsplit=1)[0]
    return ranges(line)


def identify(code, raw):
    text = clean(raw).replace("−", "-")
    if code not in text[:350]:
        return {"kind": "code"}
    match = MARK.search(text, 88)
    if not match:
        return {"kind": "heading"}
    left = text[: match.start()]
    right = text[match.end() : match.end() + 800]
    old = section(left)
    both = bool(
        re.search(
            "修正前(?:修正后|.{0,8}修正后)|原预计最新预计|前次预计最新预计", right[:300]
        )
    )
    new = section(right)
    if both:
        if len(new) != 2 or old and old != new[:1]:
            return {"kind": "columns"}
        old, new = new[:1], new[1:]
    if len(old) != 1:
        return {"kind": "before"}
    if len(new) != 1:
        return {"kind": "after"}
    return classify(old[0], new[0], both)


def classify(old, new, both=False):
    kind = "up" if new[0] > old[1] else "down" if new[1] < old[0] else "overlap"
    return {
        "kind": kind,
        "oldLow": old[0],
        "oldHigh": old[1],
        "newLow": new[0],
        "newHigh": new[1],
        "columns": both,
    }


def source():
    rows, stats = titles()
    docs = json.loads(gzip.decompress((HERE / "docs.json.gz").read_bytes()))
    assert len(rows) == len(docs) and all(
        all(r[k] == d[k] for k in r) for r, d in zip(rows, docs, strict=True)
    )
    return docs, stats


def build(folder):
    docs, stats = source()
    for r in docs:
        p = folder / r["id"]
        if "sha256" not in r:
            r["kind"] = "missing"
            continue
        assert hashlib.sha256(p.read_bytes()).hexdigest() == r["sha256"]
        text = p.with_suffix(".txt").read_text()
        assert len(clean(text)) == r["length"]
        r.update(identify(r["code"], text))
    print(stats, Counter(r["kind"] for r in docs))
    (HERE / "classified.json.gz").write_bytes(
        gzip.compress(
            json.dumps(docs, ensure_ascii=False, separators=(",", ":")).encode(),
            mtime=0,
        )
    )


if __name__ == "__main__":
    build(Path(sys.argv[1]))
