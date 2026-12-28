"""Cross-check only. Never use commission retrieval or post-event metadata for signals."""

import gzip
import hashlib
import html
import json
import re
import subprocess
import sys
import time
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

P = Path(__file__).resolve().parent
URL = "https://www.csrc.gov.cn/searchList/381f871b8e39494d8e395b0854b6eec0?_isAgg=true&_isJson=true&_pageSize=20&_template=index&_rangeTimeGte=&_channelName=&page="


def load(i):
    p = CACHE / str(i)
    if not p.exists():
        for n in range(4):
            time.sleep(1 + n)
            try:
                r = subprocess.check_output(
                    ["curl", "-fsSL", "--max-time", "18", URL + str(i)]
                )
                assert json.loads(r)["data"]["page"] == i
                p.write_bytes(r)
                break
            except (
                subprocess.CalledProcessError,
                ValueError,
                AssertionError,
                KeyError,
            ):
                pass
    return json.loads(p.read_bytes())["data"]


def clean(s):
    return re.sub(r"\s|<[^>]+>", "", unicodedata.normalize("NFKC", html.unescape(s)))


def records():
    a = load(1)
    print(a["total"], a["rows"], flush=True)
    with ThreadPoolExecutor(3) as pool:
        items = [
            v
            for data in pool.map(
                load, range(1, 1 + (a["total"] + a["rows"] - 1) // a["rows"])
            )
            for v in data["results"]
        ]
    assert len(items) == len({v["url"] for v in items}) == a["total"]
    return items


def extract(s):
    # Limit to the summary. Ignore later comments or earlier meetings.
    s = clean(s).split("审核意见")[0]
    s = re.split("公告如下[:：]|现公告如下[:：]|审核结果如下[:：]", s)[-1]
    s = re.sub(r"^一[、.]审核结果[:：]?", "", s)
    results = []
    rx = r"([\u4e00-\u9fff0-9A-Za-z()·&-]{2,34}?股份有限公司)(?:\([^)]{0,40}\))?[,:、。]*?(未获(?:得)?通过|未通过|获?有条件通过|获?无条件通过)"
    for m in re.finditer(rx, s):
        name = m[1]
        if any(
            w in name
            for w in ("通过", "审核结果", "召开", "公告", "如下", "审核委员会")
        ):
            continue
        results.append([name, "F" if "未" in m[2] else "U" if "无" in m[2] else "C"])
    return results


def snapshot():
    rows = []
    for r in records():
        date = r["publishedTimeStr"][:10]
        if date < "2010-12-01" or date >= "2023-02-17":
            continue
        rows.append(
            {
                "day": date,
                "url": "https:" + r["url"] if r["url"].startswith("//") else r["url"],
                "hash": hashlib.sha256(r["content"].encode()).hexdigest(),
                "items": extract(r["content"]),
            }
        )
    (P / "official.json.gz").write_bytes(
        gzip.compress(
            json.dumps(rows, ensure_ascii=False, separators=(",", ":")).encode(),
            mtime=0,
        )
    )
    print(
        len(rows),
        sum(bool(r["items"]) for r in rows),
        sum(len(r["items"]) for r in rows),
    )


def compare(pdf):
    from collections import Counter
    from datetime import date

    records = json.loads(gzip.decompress((P / "official.json.gz").read_bytes()))
    docs = json.loads(gzip.decompress((P / "docs.json.gz").read_bytes()))
    out = []
    for r in docs:
        f = pdf / (r["id"] + ".txt")
        if not f.exists():
            continue
        body = clean(f.read_text())
        matches = []
        for rec in records:
            diff = (date.fromisoformat(r["date"]) - date.fromisoformat(rec["day"])).days
            if -1 <= diff <= 10:
                matches.extend(
                    (abs(diff), diff, name, k, rec["url"], rec["day"])
                    for name, k in rec["items"]
                    if name in body[:1100]
                )
        if not matches:
            continue
        first = min(matches)
        if sum(m[0] == first[0] for m in matches) > 1:
            continue
        _, diff, name, k, url, day = first
        ok = r["kind"] == k or (r["kind"] == "G" and k in ["U", "C"])
        out.append(
            {
                "id": r["id"],
                "code": r["code"],
                "name": name,
                "companyDate": r["date"],
                "regDate": day,
                "gap": diff,
                "classified": r["kind"],
                "official": k,
                "ok": ok,
                "url": url,
            }
        )
    (P / "cross.json.gz").write_bytes(
        gzip.compress(
            json.dumps(out, ensure_ascii=False, separators=(",", ":")).encode(), mtime=0
        )
    )
    print(
        len(out),
        Counter(r["gap"] for r in out),
        Counter((r["classified"], r["official"]) for r in out),
    )


if __name__ == "__main__":
    CACHE = Path(sys.argv[1])
    CACHE.mkdir(parents=True, exist_ok=True)
    snapshot()
    if len(sys.argv) > 2:
        compare(Path(sys.argv[2]))
