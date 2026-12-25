"""Reconcile distributions and read issuer dates, never using market returns."""

import hashlib
import io
import logging
import re
from collections import Counter
from datetime import date

from pypdf import PdfReader

from fetch213 import universe, urls
from notices213 import notes
from source213 import CACHE, END, get, read, write

logging.getLogger("pypdf").setLevel(logging.ERROR)


def sha(b):
    return hashlib.sha256(b).hexdigest()


def plain(s):
    return re.sub(r"\s+", " ", re.sub("<[^>]+>", " ", s))


def info(k, n):
    raw = {t: get(urls(k)[t], k + "-" + t) for t in ["profile", "action", "notes"]}
    idx = re.search("跟踪标的 (.+?) ◆", plain(raw["profile"].decode()))[1].replace(
        " ", ""
    )
    s = raw["action"].decode()
    i, j = s.index("分红送配详情"), s.index("拆分详情")
    a = plain(s[i:j])
    b = plain(s[j : s.index("分红送配公告", j)])
    div = re.findall(
        r"(\d{4}-\d{2}-\d{2}) (\d{4}-\d{2}-\d{2}) 每10份派现金([\d.]+)元 (\d{4}-\d{2}-\d{2})",
        a,
    )
    assert len(div) == a.count("每10份派"), (k, a)
    splits = re.findall(r"(\d{4}-\d{2}-\d{2}) (\S+) ([\d.]+:[\d.]+)", b)
    assert len(splits) == len(re.findall(r"\d{4}-\d{2}-\d{2}", b)), (k, b[:150])
    return {
        "name": n,
        "index": idx,
        "urls": urls(k),
        "hash": {t: sha(z) for t, z in raw.items()},
        "notes": notes(k),
        "splits": splits,
        "actions": [
            [r, x, round(float(c) / 10, 7), p]
            for r, x, c, p in div
            if "2012" <= x <= END
        ],
    }


def parse(key, mode="plain"):
    raw = (CACHE / (key + ".pdf")).read_bytes()
    text = (
        "".join(
            p.extract_text(extraction_mode=mode)
            for p in PdfReader(io.BytesIO(raw)).pages[:3]
        )
        if b"%PDF" in raw[:8]
        else raw.decode()
    )
    s = re.sub(r"\s", "", text)
    i = s.find("权益登记日")
    chunk = s[max(0, i) : max(0, i) + 130]

    def first(marker):
        m = re.search(
            marker + r".{0,18}?(20\d\d)[年./-](\d{1,2})[月./-](\d{1,2})", chunk
        )
        return date(*map(int, m.groups())).isoformat() if m else None

    dates = [first(x) for x in ["权益登记日", "除息日", "发放日"]]
    if (
        (None in dates or not dates[0] < dates[1] <= dates[2])
        and mode == "plain"
        and b"%PDF" in raw[:8]
    ):
        return parse(key, "layout")
    return {"sha": sha(raw), "excerpt": chunk.split("分红对象")[0], "dates": dates}


def main():
    data = {k: info(k, n) for k, n in sorted(universe().items())}
    base = {
        (k, r, x, float(c), p)
        for k, _, r, x, c, p in read("distribution.json.gz")["rows"]
        if k in data and x >= "2013"
    }
    new = {(k, *a) for k, t in data.items() for a in t["actions"] if a[1] >= "2013"}
    print(
        len(base),
        len(new),
        list(new ^ base)[:5],
        Counter(t["index"] for t in data.values()).most_common(12),
        flush=True,
    )
    for t in data.values():
        t["documents"] = {}
        for _, i, _ in t["notes"]:
            assert (CACHE / (i + ".pdf")).exists()
            t["documents"][i] = parse(i)
    write("facts.json.gz", data)


if __name__ == "__main__":
    main()
