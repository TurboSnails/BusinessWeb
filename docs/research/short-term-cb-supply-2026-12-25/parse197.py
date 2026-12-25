"""Validate the three paid tranches against original face value, without prices."""

import hashlib
import re
import unicodedata
from collections import Counter
from itertools import product
from pathlib import Path

from fetch197 import CACHE, HERE, read, universe, write


def clean(text):
    return re.sub(r"\s|,", "", unicodedata.normalize("NFKC", text))


def split(text):
    s = clean(text).replace("原A股股东", "原股东")
    s = re.sub(
        "网下机构投资者[0—–/-]+(?=[^0-9])|不安排网下发行|不安排网下认购|网下机构投资者不适用不适用|网下发行总量[(]主承销商包销[)]",
        "",
        s,
    )
    s = s.replace("网下发行最终数量(保荐机构包销)", "").replace(
        "网上网下投资者放弃认购", "网上投资者放弃认购"
    )
    if "不针对投资者网下发行" in s:
        s = s.replace("网下发行最终总量", "").replace("不针对投资者网下发行", "")
    if "网下" in s:
        return "offline"
    m = re.search(r"一[、.]|原股东优先配售结果", s)
    if not m:
        return "sections"
    a = s[m.start() :]
    b = re.search("二[、.]", a)
    c = re.search("三[、.]", a)
    if not (b and c and c.start() > b.start()):
        return "sections"
    if (
        "优先配售结果" in a[b.start() : c.start()]
        and "网上" in a[c.start() : c.start() + 16]
    ):
        fourth = a.index("四、", c.start())
        return (
            a[b.start() : c.start()],
            a[c.start() : fourth],
            a[fourth:].split("五、")[0],
        )
    if re.match("一、(?:本次可转债)?网上", a):
        return s[: m.start()], a[: b.start()], a[b.start() : c.start()]
    return (a[: b.start()], a[b.start() : c.start()], a[c.start() :].split("四、")[0])


def pairs(section, unit):
    # quantity followed by cash face, sometimes in adjacent PDF table cells
    out = set()
    for m in re.finditer(r"(?<!\d)([1-9]\d{0,9})(?!\d)", section):
        n = int(m[1])
        if n % unit == 0 and n >= unit:
            out.add(n)
    # Fused number fields in table rows and item numbers in numbered lists.
    for m in re.finditer(
        r"(?<!\d)([1-9]\d{0,9})\1(?:" + ("000" if unit == 1000 else "00") + ")", section
    ):
        out.add(int(m[1]) * unit)
    for m in re.finditer(
        r"(?<!\d)([1-9]\d{0,9})(?:2、|[张手]|(?=网上投资者))", section
    ):
        n = int(m[1]) * unit
        if str(n) in section:
            out.add(n)
    for m in re.finditer(
        r"(?<!\d)([1-9]\d{0,9})(?:" + ("000" if unit == 1000 else "00") + r")\1",
        section,
    ):
        out.add(int(m[1]) * unit)
    for m in re.finditer(
        r"(?<!\d)([1-9]\d{0,9})\1\1(?:" + ("000" if unit == 1000 else "00") + ")",
        section,
    ):
        out.add(int(m[1]) * unit)
    for m in re.finditer(
        r"(?<!\d)([1-9]\d{0,9})\.00\1(?:" + ("000" if unit == 1000 else "00") + ")",
        section,
    ):
        out.add(int(m[1]) * unit)
    for m in re.finditer(
        r"(?<!\d)([1-9]\d{0,9})" + ("手" if unit == 1000 else "张"), section
    ):
        out.add(int(m[1]) * unit)
    for m in re.finditer(r"(?<!\d)([1-9]\d{1,16})\.\d{2}", section):
        for i in range(1, len(m[1])):
            n = int(m[1][:i]) * unit
            if m[0][i:] == f"{n / 10000:.2f}":
                out.add(n)
    return out


def parse(text, face, other=""):
    chunks = split(text)
    if isinstance(chunks, str):
        return {"status": chunks}
    p, w, u = chunks
    if "原股东" not in p or "网上" not in w or "包销" not in u:
        return {"status": "labels"}
    holder = p
    online = re.split(r"3、网上|3[.](?:网上)", w)[0]
    if "网上社会公众投资者" in online:
        online = online.split("网上社会公众投资者")[-1]
    elif "网上投资者" in online:
        online = online.split("网上投资者", 1)[-1]
    if "网上社会公众投资者" not in w:
        online += "".join(re.findall("网上社会公众投资者[0-9.]+", clean(text)))
    if other:
        holder += clean(other).split("网上发行申购")[0]
    matches = set()
    for unit in [100, 1000]:
        a, b, c = [pairs(s, unit) for s in [holder, online, u]]
        for x, y, z in product(a, b, c):
            if x + y + z == face:
                matches.add((x, y, z))
    if len(matches) == 1:
        x, y, z = matches.pop()
        return {"status": "ok", "P": x, "W": y, "U": z, "method": "section_balance"}
    return {"status": "no_balance"}


def sources():
    rows = {}
    for file in ["notices", "extra", "recovered"]:
        rows.update(read(HERE / (file + ".json.gz")))
    assert set(rows) == set(universe())
    return rows


def verified(r):
    from fetch197 import extract

    pdf = CACHE / Path(r["path"]).name.lower()
    if not pdf.with_suffix(".txt").exists() or not pdf.exists():
        extract(r)
    assert hashlib.sha256(pdf.read_bytes()).hexdigest() == r["hash"]
    return pdf.with_suffix(".txt").read_text()


LISTING = {
    "path": "finalpage/2020-11-13/1208737020.PDF",
    "date": "2020-11-13",
    "stock": "603528",
    "title": "公开发行可转换公司债券上市公告书",
    "hash": "f97a974a87eb4f607d2dc09df838152f7110421a075ed22f821cec83c6d06221",
}


def corroborate(text, k, r):
    unit = 1000 if k.startswith("11") else 100
    for label in ["P", "W", "U"]:
        amount = r[label]
        assert amount % unit == 0 and str(amount // unit) in text, (k, label, amount)
        assert str(amount) in text or f"{amount / 10000:.2f}" in text, (k, label)
    assert r["P"] + r["W"] + r["U"] == r["face"]


def build(docs):
    supplemental = read(HERE / "priority.json.gz")
    out = {}
    for k, meta in universe().items():
        r = docs.get(k)
        out[k] = meta | {"status": "missing"}
        if r is None:
            continue
        assert meta["stock"] == r["stock"] and meta["issue"] < r["date"] < meta["list"]
        text = verified(r)
        result = parse(text, meta["face"])
        if k in supplemental and result["status"] == "no_balance":
            alt = supplemental[k]
            assert (
                meta["stock"] == alt["stock"]
                and meta["issue"] < alt["date"] <= r["date"]
            )
            other = verified(alt)
            result = parse(text, meta["face"], other)
            text += other
            result["companion"] = alt["path"]
        if k == "113604":
            # Issuance notice reports payments exceeding the entire issue.
            # Check all three counts on pages 13 and 14 of the pre-listing filing.
            from pypdf import PdfReader

            verified(LISTING)
            assert (
                LISTING["stock"] == meta["stock"]
                and meta["issue"] < LISTING["date"] < meta["list"]
            )
            doc = PdfReader(CACHE / "1208737020.pdf")
            for page in [12, 13]:
                s = clean(doc.pages[page].extract_text())
                assert (
                    "原股东优先配售多伦转债527560手" in s
                    and "网上最终缴款认购110352手" in s
                    and "包销数量为2088手" in s
                )
            text = clean(text)
            assert "527560527560000" in text and "2088手包销金额为2088000" in text
            result = {
                "status": "ok",
                "P": 527560000,
                "W": 110352000,
                "U": 2088000,
                "method": "listing",
                "companion": LISTING["path"],
            }
        elif result["status"] == "ok":
            corroborate(clean(text), k, result | meta)
        published = (
            LISTING["date"]
            if result["status"] == "ok" and result["method"] == "listing"
            else r["date"]
        )
        out[k] = (
            meta
            | {"published": published, "path": r["path"], "hash": r["hash"]}
            | result
        )
    print(Counter(r["status"] for r in out.values()))
    return out


if __name__ == "__main__":
    write(HERE / "supply.json.gz", build(sources()))
