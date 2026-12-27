"""Freeze raw unadjusted quotes and reconcile on-exchange cash entitlements."""

import gzip
import hashlib
import itertools
import json
import re
import sys
from collections import Counter
from datetime import date
from decimal import Decimal
from pathlib import Path

from fetch276 import END, LIST, annual, notes, pdf, universe, urls

ROOT = Path(__file__).resolve().parent


def save(name, data):
    raw = (
        json.dumps(data, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
        + "\n"
    ).encode()
    (ROOT / name).write_bytes(gzip.compress(raw, mtime=0))


def read(path):
    return json.loads(gzip.decompress(path.read_bytes()))


def units(value, scale):
    v = Decimal(str(value)) * scale
    assert v == int(v), (value, scale)
    return int(v)


def doc_fields(text):
    s = re.sub(r"\s", "", text).replace("（", "(").replace("）", ")")
    marker = s.find("权益登记日")
    chunk = s[marker : marker + 110]

    def dates(t):
        out = []
        for r in re.findall(r"(20\d\d)[年./-](\d{1,2})[月./-](\d{1,2})", t):
            try:
                out.append(date(*map(int, r)).isoformat())
            except ValueError:
                pass
        return out

    section = chunk.split("除息日")
    rd = dates(section[0])
    ex = dates(section[1].split("发放日")[0]) if len(section) > 1 else []
    money = re.search(r"(?:分红|分配)方案.{0,24}?10份.{0,26}?([0-9]+\.[0-9]+)", s)
    return rd[0] if rd else None, max(ex, default=None), money[1] if money else None


def actions(raw):
    s = raw.decode()
    s = re.sub(
        r"\s+",
        " ",
        re.sub(
            "<[^>]+>",
            " ",
            s[
                s.index("分红送配详情") : s.index(
                    "分红送配公告", s.index("分红送配详情")
                )
            ],
        ),
    )
    rows = re.findall(
        r"(\d{4}-\d{2}-\d{2}) (\d{4}-\d{2}-\d{2}) 每10份派现金([\d.]+)元 (\d{4}-\d{2}-\d{2})",
        s,
    )
    assert len(rows) == s.count("每10份派") and all(a == b for a, b, *_ in rows)
    return {a: units(v, 10000) for a, b, v, p in rows if a < END}


def main(cache):
    manifest = {}

    def get(key, url):
        b = (cache / key).read_bytes()
        manifest[key] = [url, hashlib.sha256(b).hexdigest()]
        return b

    days = [
        r[0]
        for r in read(ROOT.parent / "short-term-twins-2026-12-25/prices.json.gz")[
            "510300"
        ]["rows"]
        if "2021-06-21" <= r[0] <= END
    ]
    nextday = dict(itertools.pairwise(days))
    names = universe(get("list", LIST))
    assert len(names) == 104
    tape = {}
    divs = {}
    qc = Counter()
    events = []
    for c in names:
        raw = {k: get(c + "-" + k, u) for k, u in urls(c).items()}
        if c != "508097":
            assert "暂无拆分信息" in raw["action"].decode()
        f10 = actions(raw["action"]) if c != "508097" else {}
        st = {
            r["day"]: r
            for r in json.loads(raw["sina"] or "null") or []
            if r["day"] <= END
        }
        tx = {}
        for y in range(int(min(st)[:4]) if st else 2021, 2027, 2):
            f = c + "-" + str(y)
            js = json.loads(get(f, annual(c, y)))
            bars = js["data"][("sh" if c[0] == "5" else "sz") + c].get("day") or []
            assert len(bars) < 640 or bars[0][0] < str(y)
            for row in bars:
                d = row[0]
                if d[:4] < str(y) or d > END:
                    continue
                assert d in nextday or d == END
                assert d not in tx
                o, h, l, cl = [units(row[i], 1000) for i in (1, 3, 4, 2)]
                v, amt = units(row[5], 100), units(row[8], 10000)
                assert 0 < l <= min(o, cl) <= max(o, cl) <= h and v > 0 and amt > 0
                tx[d] = [o, h, l, cl, v, amt]
                qc["quotes"] += 1
                if not l - 5 <= amt * 1000 / v <= h + 5:
                    qc["vwap"] += 1
                if d in st:
                    qc["common"] += 1
                    t = st[d]
                    op, hi, lo, cp = [
                        units(t[key], 1000) for key in ("open", "high", "low", "close")
                    ]
                    qc["ohlc"] += int([op, hi, lo, cp] != tx[d][:4])
                    qc["openClose"] += int((op, cp) != (o, cl))
                    qc["volume"] += int(abs(int(t["volume"]) / v - 1) > 0.01)
        assert not st.keys() - tx.keys()
        if tx:
            tape[c] = tx
        divs[c] = {}
        for z in notes(json.loads(raw["verified"])):
            k = z["ID"]
            get(k + ".pdf", pdf(k))
            text = (cache / (k + ".txt")).read_text()
            if not text and (cache / (k + ".ocr")).exists():
                text = (cache / (k + ".ocr")).read_text()
            a, x, m = doc_fields(text)
            pub = z["PUBLISHDATEDesc"]
            if a and a >= END:
                qc["later"] += 1
                continue
            if c == "508097":
                assert a and m
                f10[a] = units(m, 10000)
            near = [
                d
                for d in f10
                if 0 <= (date.fromisoformat(d) - date.fromisoformat(pub)).days <= 15
            ]
            if len(near) != 1:
                raise ValueError((c, k, pub, a, x, m, near))
            d = near[0]
            v = f10.pop(d)
            match = [a == d, x == nextday[d], bool(m) and Decimal(m) * 10000 == v]
            if c == "508001" and not match[2]:
                assert a == d and x == nextday[d] and abs(Decimal(m) * 10000 - v) <= 20
                v = units(m, 10000)
                qc["amountOverride"] += 1
            elif not all(match):
                # Column order varies in scanned two-column PDF tables. Check the two
                # literal dates in the distribution section and the amount anywhere.
                norm = re.sub(r"\s+", "", text)
                excerpt = norm.split("权益登记日", 1)[1][:165]
                for check_date in (d, nextday[d]):
                    y, month, day = map(int, check_date.split("-"))
                    assert re.search(rf"{y}年0?{month}月0?{day}", excerpt), (k, excerpt)
                assert str(v / 10000) in norm and "场内" in excerpt
                qc["extraCheck"] += 1
            if c == "508097":
                qc["noticeOnly"] += 1
            divs[c][nextday[d]] = v
            events.append([c, k, pub, d, nextday[d], v, match])
        assert not f10, (c, f10)
    print(qc, len(tape), len(events), names.keys() - tape.keys())
    save("sources.json.gz", manifest)
    save(
        "panel.json.gz",
        {
            "names": names,
            "days": days,
            "tape": tape,
            "divs": divs,
            "qc": dict(qc),
            "events": events,
        },
    )


if __name__ == "__main__":
    main(Path(sys.argv[1]))
