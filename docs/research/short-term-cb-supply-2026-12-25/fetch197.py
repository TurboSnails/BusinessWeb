"""Cache title searches and official issuer disclosures. Archive metadata only."""

import calendar
import datetime as dt
import gzip
import hashlib
import json
import logging
import re
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import urlencode

HERE = Path(__file__).resolve().parent
CACHE = Path("/tmp/cb197")
SNAP = HERE.parent / "cbond-double-low-2026-11-30/inputs.json.gz"
BASE = "https://www.cninfo.com.cn/new/hisAnnouncement/query"
PDF = "https://static.cninfo.com.cn/"
CACHE.mkdir(exist_ok=True)
logging.disable(logging.WARNING)


def read(file):
    return json.loads(gzip.decompress(file.read_bytes()))


def write(file, obj):
    raw = json.dumps(
        obj, ensure_ascii=False, allow_nan=False, separators=(",", ":")
    ).encode()
    file.write_bytes(gzip.compress(raw, mtime=0))


def universe():
    out = {}
    for r in read(SNAP)["cb_list"]:
        k = r["SECURITY_CODE"]
        day = (r["LISTING_DATE"] or "")[:10]
        if k.startswith("404") or not ("2018-01-01" <= day <= "2026-10-15"):
            continue
        out[k] = {
            "stock": r["CONVERT_STOCK_CODE"],
            "list": day,
            "issue": r["VALUE_DATE"][:10],
            "face": round(r["ACTUAL_ISSUE_SCALE"] * 1e8),
        }
    assert len(out) == 936
    return out


def load(url, params=None):
    cmd = ["curl", "--compressed", "-fsSL", "--max-time", "20", "-A", "Mozilla/5.0"]
    if params:
        data = urlencode(params)
        file = CACHE / (hashlib.sha256(data.encode()).hexdigest() + ".json")
        cmd += ["-d", data]
    else:
        file = CACHE / (url.split("/")[-1].lower())
    if not file.exists():
        for delay in [0, 2, 6]:
            if delay:
                time.sleep(delay)
            try:
                raw = subprocess.check_output([*cmd, url])
                if params:
                    assert "totalAnnouncement" in json.loads(raw)
                else:
                    assert raw.startswith(b"%PDF")
                file.write_bytes(raw)
                break
            except (ValueError, subprocess.CalledProcessError, AssertionError):
                continue
        else:
            raise ValueError(url)
    return file


def index(start, end, keyword="可转换公司债券发行结果公告"):
    out = {}
    for page in range(1, 19):
        p = {
            "pageNum": page,
            "pageSize": 30,
            "column": "szse",
            "tabName": "fulltext",
            "plate": "",
            "stock": "",
            "category": "",
            "trade": "",
            "seDate": start + "~" + end,
            "sortName": "",
            "sortType": "",
            "isHLtitle": "true",
            "searchkey": keyword,
        }
        time.sleep(0.4)
        z = json.loads(load(BASE, p).read_bytes())
        for a in z["announcements"] or []:
            title = re.sub(r"</?em>|\s", "", a["announcementTitle"])
            if not re.search("债(?:券)?(?:之)?发行结果公告", title):
                continue
            date = (
                dt.datetime.fromtimestamp(
                    a["announcementTime"] / 1000, dt.timezone(dt.timedelta(hours=8))
                )
                .date()
                .isoformat()
            )
            path = a["adjunctUrl"]
            if re.fullmatch("finalpage/[0-9-]+/[0-9]+[.]PDF", path, re.IGNORECASE):
                out[path] = {
                    "date": date,
                    "stock": a["secCode"],
                    "path": path,
                    "title": title,
                }
        if page * 30 >= z["totalAnnouncement"]:
            break
    assert z["totalAnnouncement"] < 500
    return list(out.values())


def extract(r):
    from pypdf import PdfReader

    file = load(PDF + r["path"])
    dest = file.with_suffix(".txt")
    if not dest.exists():
        doc = PdfReader(file)
        dest.write_text("\f".join(page.extract_text() for page in doc.pages[:10]))
    return hashlib.sha256(file.read_bytes()).hexdigest()


def retrieve(k, r):
    try:
        return r | {"hash": extract(r)}
    except Exception as exc:  # noqa: BLE001
        print("failure", k, str(exc)[:100], flush=True)
        return r


def quarter(y, m):
    start = f"{y}-{m:02d}-01"
    end = f"{y}-{m + 2:02d}-{calendar.monthrange(y, m + 2)[1]}"
    try:
        z = index(start, end)
        print(start, len(z), flush=True)
        return z
    except (ValueError, AssertionError):
        print("missing", start, flush=True)
        return []


def main():
    pool = universe()
    periods = [
        (y, m)
        for y in range(2017, 2027)
        for m in [1, 4, 7, 10]
        if (2017, 10) <= (y, m) <= (2026, 10)
    ]
    seen = {}
    tasks = {}
    with (
        ThreadPoolExecutor(max_workers=3) as queries,
        ThreadPoolExecutor(max_workers=4) as pdfs,
    ):
        for notices in queries.map(lambda z: quarter(*z), reversed(periods)):
            seen.update({v["path"]: v for v in notices})
            for k, u in pool.items():
                if k in tasks:
                    continue
                matches = [
                    r
                    for r in seen.values()
                    if r["stock"] == u["stock"] and u["issue"] < r["date"] < u["list"]
                ]
                if matches:
                    r = min(matches, key=lambda x: (x["date"], x["path"]))
                    if not (CACHE / Path(r["path"]).name.lower()).exists():
                        time.sleep(0.38)
                    tasks[k] = pdfs.submit(retrieve, k, r)
    rows = {k: f.result() for k, f in sorted(tasks.items())}
    print("total", len(rows), "missing", len(pool) - len(rows), flush=True)
    write(HERE / "notices.json.gz", rows)
    write(HERE / "titles.json.gz", sorted(seen.values(), key=lambda r: r["path"]))


if __name__ == "__main__":
    main()
