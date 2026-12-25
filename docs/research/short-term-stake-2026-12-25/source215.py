"""CNINFO screening and PDF collection without prices."""

import json
import logging
import re
import subprocess
import time
import unicodedata
from concurrent.futures import ThreadPoolExecutor

from fetch215 import HERE, KEYS, cache, read

logging.getLogger("pypdf").setLevel(logging.ERROR)


def clean(s):
    return re.sub(r"\s+", "", unicodedata.normalize("NFKC", s))


def classify(r):
    title = clean(r["title"])
    if not re.fullmatch("(60|68|00|30)[0-9]{4}", r["code"]):
        return "market"
    if re.search(
        "已取消|更新|撤销|作废|更正|补充|修订|取消|法律意见|核查意见|独立意见|回复",
        title,
    ):
        return "document"
    if re.search(
        "减持|被动|转股|非公开发行|无偿划转|协议转让|股权激励|H股|B股|境外|回购注销|可转债",
        title,
        re.IGNORECASE,
    ):
        return "other_action"
    m = re.search(
        r"增持([^%]{0,28}?)(?:达到(?:或(?:者)?超过)?|超过)(?:公司|上市公司|本公司|股份|总股本|股本总额|已发行|的|比例|占|发行|有表决权)*([12])(?:\.0+)?%",
        title,
    )
    if (
        not m
        or "不超过" in m[0]
        or re.search(
            "计划|所持|持股比例|持有|后持|合计持股|不超过|超过上限|拟|承诺", m[1]
        )
        or "拟增持" in title
    ):
        return "threshold"
    return m[2]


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
    return {r["id"]: r for r in rows() if classify(r) in ("1", "2")}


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
        for _ in range(45):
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
                    print(len(seen))
            if final:
                break
            time.sleep(3)
    print("done", len(seen))


if __name__ == "__main__":
    main()
