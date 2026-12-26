"""Archived terms are sourced before any prices. Do not infer trading data from outcomes."""

import hashlib
import re
import time
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from datetime import date


from fetch236 import CACHE, END, HERE, START, f, write

# isort: split
from quotes209 import read


def clean(s):
    return re.sub(r"\s+", "", unicodedata.normalize("NFKC", s))


def classify(code, title):
    s = clean(title)
    if not re.fullmatch("(60|68|00|30)[0-9]{4}", code):
        return "market"
    if re.search(
        "已取消|修订|更正|撤销|作废|补充|更新|意见|回复|审计|督导|核查|B股|H股|境外",
        s,
        re.I,
    ):
        return "excluded"
    if s.endswith("要约收购报告书摘要"):
        return "intent"
    if s.endswith("要约收购报告书"):
        return "formal"
    if re.search("要约收购.{0,18}结果", s) and "公告" in s:
        return "other" if re.search("票据|昆仑国际金融|策源置业", s) else "result"
    return "other"


def source():
    unique = {}
    for b in read(HERE / "titles.json.gz"):
        assert len(b["rows"]) == b["n"]
        for r in b["rows"]:
            assert unique.setdefault(r["id"], r) == r
    out = []
    for r in unique.values():
        d = max(
            r["stamp"][:10], date.fromisoformat(r["path"].split("/")[1]).isoformat()
        )
        g = classify(r["stock"], r["title"]) if START <= d <= END else "late"
        out.append({**r, "code": r["stock"], "date": d, "group": g})
    return sorted(out, key=lambda x: (x["date"], x["id"]))


def get(r):
    import pymupdf

    assert re.fullmatch(r"finalpage/[0-9-]+/[0-9]+\.PDF", r["path"], re.I)
    txt = CACHE / (r["id"] + ".txt")
    pdf = CACHE / r["path"].split("/")[-1].lower()
    if not txt.exists():
        time.sleep(1.1)
        try:
            pdf = f.load(f.PDF + r["path"])
            with pymupdf.open(pdf) as doc:
                txt.write_text("\n".join(clean(page.get_text()) for page in doc))
        except Exception as exc:
            print(r["id"], type(exc).__name__, flush=True)
    return {
        **r,
        "sha256": hashlib.sha256(pdf.read_bytes()).hexdigest() if pdf.exists() else "",
        "chars": len(txt.read_text()) if txt.exists() else 0,
    }


if __name__ == "__main__":
    targets = [
        r
        for r in source()
        if r["group"] in ("formal", "result")
        or (
            r["group"] == "other"
            and "结果" in r["title"]
            and re.search("票据|昆仑国际金融|策源置业", r["title"])
        )
    ]
    print("targets", len(targets), flush=True)
    with ThreadPoolExecutor(max_workers=4) as pool:
        result = list(
            pool.map(
                get, sorted(targets, key=lambda x: (x["group"], x["date"], x["id"]))
            )
        )
    write(HERE / "documents.json.gz", result)
