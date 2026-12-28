"""Check issue limits, actual dates and online allotment rates against issuer PDFs."""

import hashlib
import json
import re
import sys
import unicodedata
from decimal import Decimal
from pathlib import Path

from fetch356 import ARCHIVE, CACHE, ROOT, download, matched, read, universe

BASE = ARCHIVE / "short-term-newcb-2026-12-25"
DAYS = json.loads((BASE / "calendar.json").read_bytes())


def extract(v, partial):
    fname = v["path"].split("/")[-1].lower()
    old = [p / fname for p in (CACHE, Path("/tmp/allot189"), Path("/tmp/cb197"))]
    if partial and not any(p.exists() for p in old):
        return None, None
    file = download(v)
    h = hashlib.sha256(file.read_bytes()).hexdigest()
    dest = CACHE / (h + ".terms")
    if not dest.exists():
        import pymupdf

        with pymupdf.open(file) as pdf:
            s = "".join(
                re.sub(r"(?m)^\s*\d{1,2}\s*$", "", page.get_text())
                for page in pdf.pages(0, min(32, len(pdf)))
            )
        dest.write_text(re.sub(r"[\s,，]", "", unicodedata.normalize("NFKC", s)))
    return h, dest.read_text()


def day(d):
    y, m, t = map(int, d.split("-"))
    return f"{y}年0?{m}月0?{t}日"


def ratevalues(s):
    # Enjie: the repeated page header splits the sentence before the percentage.
    s = s.replace("证券代码:002812股票简称:恩捷股份公告编号:2020-012", "")
    return re.findall(
        r"(?:网上(?:发行|申购)?|最终)?中签率(?:为|是|约为|为约|:|=|约|达|为:|确定为){0,2}([0-9]+[.]\d{4,16})%",
        s,
    )


def capok(s):
    return bool(
        re.search(
            r"(?:账户|帐户|投资者|单户|转债申购).{0,19}(?:上限|最高|最多|不得超过|不超过).{0,15}(?:1000手|1万张|10000张|100万元)",
            s,
        )
    )


def choose(k, rows):
    key = {"110056": "1205924775", "123047": "1207391242", "110055": "1205903058"}.get(
        k
    )
    if key:
        rows = [r for r in rows if key in r["path"]]
    (v,) = rows
    return v


# Manually transcribed online allocations (ten bonds per lot); see AUDIT.md.
CHECKS = {
    "128053": 631532,
    "110055": 117357,
    "110056": 128404,
    "123047": 73370,
    "110060": 212093,
    "127024": 535651,
    "113644": 478697,
    "127045": 1493866,
    "128095": 354593,
}


def main(partial):
    offers = read(ROOT / "offers.json.gz") | read(ROOT / "supplement.json.gz")
    rates = matched("rate")
    stock = universe()
    reg = read(ROOT / "register.json.gz")["items"]
    assert (
        len(stock) == 482
        and stock.keys() == reg.keys() == offers.keys() == rates.keys()
    )
    proof = {}
    for j, (k, e) in enumerate(stock.items()):
        o = offers[k]
        rr = choose(k, rates[k])
        start = e["start"]
        assert (
            o["code"] == e["stock"] == rr["code"] and o["date"] <= start <= rr["date"]
        )
        pay = DAYS[DAYS.index(start) + 2]
        row = {"offer": o["path"], "rateDoc": rr["path"], "pay": pay}
        h, s = extract(o, partial)
        if s:
            row.update(
                cap=capok(s),
                stock=e["stock"] in s,
                sub=bool(
                    re.search(day(start) + r".{0,8}T日|T日.{0,8}" + day(start), s)
                ),
                date=bool(re.search(day(pay) + r".{0,8}T\+2|T\+2.{0,8}" + day(pay), s)),
                offerHash=h,
            )
            if not all(row.values()):
                print(
                    "offer", k, [a for a, b in row.items() if not b], h[:10], flush=True
                )
        h, s = extract(rr, partial)
        if s:
            em = str(reg[k]["ONLINE_GENERAL_LWR"])
            vals = sorted(set(ratevalues(s)))
            if len(vals) != 1 or Decimal(vals[0]) != Decimal(em) or e["stock"] not in s:
                print("rate", k, vals, em, h[:10], flush=True)
            n = re.search(r"配号(?:总数|总量|数量)(?:为|是|共计|共|:)?(\d+)", s)
            assert n, k
            row["numbers"] = int(n[1])
            row["latePayment"] = bool(
                re.search(
                    r"网上申购中签缴款.{0,19}T\+3日|T\+3日.{0,13}(?:中签|缴款)", s
                )
            )
            if row["latePayment"]:
                print("delayed", k)
            if k in CHECKS:
                hands = CHECKS[k]
                delta = abs(Decimal(hands) * 100 / row["numbers"] - Decimal(vals[0]))
                assert delta < Decimal(10) ** (-len(vals[0].split(".")[1])), (k, delta)
                assert str(hands) in s
                row["checkedHands"] = hands
            row.update(rateHash=h, values=vals, stockRate=e["stock"] in s)
        proof[k] = row
        if j % 80 == 0:
            print("processed", j, flush=True)
    print(
        "verified files",
        sum("offerHash" in x for x in proof.values()),
        sum("rateHash" in x for x in proof.values()),
        flush=True,
    )
    dest = CACHE / "proof.json" if partial else ROOT / "proof.json"
    dest.write_text(
        json.dumps(proof, ensure_ascii=False, indent=2, sort_keys=True) + "\n"
    )


if __name__ == "__main__":
    main("--partial" in sys.argv)
