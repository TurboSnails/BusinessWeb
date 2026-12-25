"""CNINFO screening and PDF collection without prices."""

import json
import logging
import re
import subprocess
import time
import unicodedata
from concurrent.futures import ThreadPoolExecutor

from fetch218 import HERE, KEYS, cache, read

logging.getLogger("pypdf").setLevel(logging.ERROR)


def clean(s):
    return re.sub(r"\s+", "", unicodedata.normalize("NFKC", s))


def classify(r):
    title = clean(r["title"])
    if not re.fullmatch("(60|68|00|30)[0-9]{4}", r["code"]):
        return "market"
    if re.search(
        "更正|补充|修订|进展|提示性风险|风险提示|已取消|撤销|终止|结案|处罚|调查结果|调查报告|调查终结|回复|问询|核查意见|说明会|澄清",
        title,
    ):
        return "document"
    if not re.search("调查通知书|立案告知书", title):
        return "other"
    if not re.search("证监|证券监督管理|证券监管|中国证券监督", title):
        return "agency"
    return "eligible"


def rows():
    if (HERE / "titles.json.gz").exists():
        return [r for z in read("titles.json.gz") for r in z["rows"]]
    return [
        {
            "code": r["secCode"],
            "title": re.sub("</?em>", "", r["announcementTitle"]),
            "id": r["announcementId"],
            "path": r["adjunctUrl"],
        }
        for q in KEYS
        for p in sorted(cache.glob(q + "_*.json"))
        for r in json.loads(p.read_bytes())["announcements"] or []
    ]


def records():
    return {r["id"]: r for r in rows() if classify(r) == "eligible"}


def pdf(r):
    from pypdf import PdfReader

    f = cache / (r["id"] + ".pdf")
    txt = f.with_suffix(".txt")
    if txt.exists():
        return
    assert re.fullmatch(r"finalpage/[0-9-]+/[0-9]+\.PDF", r["path"], re.IGNORECASE)
    if not f.exists():
        time.sleep(0.95)
        data = subprocess.check_output(
            [
                "curl",
                "-fsSL",
                "--compressed",
                "--max-time",
                "24",
                "--retry",
                "1",
                "-A",
                "Mozilla/5.0",
                "https://static.cninfo.com.cn/" + r["path"],
            ]
        )
        assert data.startswith(b"%PDF")
        f.write_bytes(data)
    reader = PdfReader(f)
    txt.write_text("\n".join(p.extract_text() for p in reader.pages[:8]))


def main():
    cache.mkdir(exist_ok=True, parents=True)
    seen = set()
    with ThreadPoolExecutor(4) as pool:
        for _ in range(160):
            final = (HERE / "titles.json.gz").exists()
            jobs = {
                i: pool.submit(pdf, r)
                for i, r in sorted(records().items())
                if i not in seen
            }
            for i, f in jobs.items():
                if f.exception():
                    print("failed", i, str(f.exception())[:90])
                seen.add(i)
                if len(seen) % 50 == 0:
                    print(len(seen), flush=True)
            if final:
                break
            time.sleep(3)
    print("done", len(seen))


if __name__ == "__main__":
    main()


def related(title):
    return bool(
        re.search(
            r"股东|实控|控制人|控制方|高管|董事|监事|管理人员|总经理|总裁|董秘|负责人|亲属|配偶|子公司|参股|关联方|供应商|持股|一致行动|原任|自然人|相关人员|先生|女士|离任|总监|实际控制|高层|董监高",
            clean(title),
        )
    )
