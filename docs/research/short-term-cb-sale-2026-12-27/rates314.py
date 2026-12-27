"""Post-result issuer validation of published percentage units."""

import gzip
import hashlib
import json
import logging
import re
import subprocess
import sys
import time
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from decimal import Decimal
from pathlib import Path
from urllib.parse import urlencode

from pypdf import PdfReader

logging.disable(logging.WARNING)
ROOT = Path(__file__).resolve().parent
BASE = "https://www.cninfo.com.cn/new/hisAnnouncement/query"


def get(url, dest, data=None):
    if not dest.exists():
        time.sleep(0.48)
        args = [
            "curl",
            "-fsSL",
            "--max-time",
            "18",
            "--retry",
            "1",
            "--compressed",
            "-A",
            "Mozilla/5.0",
        ]
        if data:
            args += ["-d", urlencode(data)]
        raw = subprocess.check_output([*args, url])
        if data:
            assert "totalAnnouncement" in json.loads(raw)
        else:
            assert raw.startswith(b"%PDF")
        dest.write_bytes(raw)
    return dest


def titles(cache):
    out = []
    for y in range(2022, 2027):
        start = max("2022-07-01", str(y) + "-01-01")
        end = min("2026-12-25", str(y) + "-12-31")
        for i in range(1, 21):
            par = {
                "pageNum": i,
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
                "searchkey": "中签率",
            }
            z = json.loads(get(BASE, cache / f"{y}-{i}.json", par).read_bytes())
            for a in z["announcements"] or []:
                name = re.sub(r"</?em>|\s", "", a["announcementTitle"])
                if not re.search("债", name):
                    continue
                path = a["adjunctUrl"]
                if re.fullmatch(r"finalpage/[0-9-]+/[0-9]+[.]PDF", path, re.IGNORECASE):
                    out.append([a["secCode"], path[10:20], path, name])
            if i * 30 >= z["totalAnnouncement"]:
                break
        print(y, z["totalAnnouncement"], len(out), flush=True)
        assert z["totalAnnouncement"] <= i * 30
    return out


def check(cache, a, rate):
    _, _day, path, title = a
    out = {"path": path, "title": title}
    try:
        file = get("https://static.cninfo.com.cn/" + path, cache / path.split("/")[-1])
        out["sha256"] = hashlib.sha256(file.read_bytes()).hexdigest()
        s = "".join(p.extract_text() for p in PdfReader(file).pages[:10])
        s = re.sub(r"\s", "", unicodedata.normalize("NFKC", s))
        candidates = re.findall(r"0\.\d{5,14}(?=%|[^\d])", s)
        out["values"] = sorted(set(candidates))
        out["match"] = any(Decimal(v) == Decimal(str(rate)) for v in candidates)
    except (OSError, ValueError, subprocess.CalledProcessError) as e:
        print("fail", path, str(e)[:40], flush=True)
    return out


def run(cache):
    cache.mkdir(exist_ok=True, parents=True)
    d = json.loads(gzip.decompress((ROOT / "checks.json.gz").read_bytes()))["issues"]
    data = json.loads(
        gzip.decompress(
            (ROOT.parent / "cbond-double-low-2026-11-30/inputs.json.gz").read_bytes()
        )
    )
    stocks = {
        v["SECURITY_CODE"]: v["CONVERT_STOCK_CODE"]
        for v in data["cb_list"]
        if v["SECURITY_CODE"] in d
    }
    print("missing stock refs", set(d) - set(stocks), flush=True)
    idx = titles(cache)
    # First listing on 2022-08-02 subscribed before July. June title search.
    idx.append(
        [
            "688026",
            "2022-06-29",
            "finalpage/2022-06-29/1213855096.PDF",
            "向不特定对象发行可转换公司债券网上中签率及优先配售结果公告",
        ]
    )
    jobs = {}
    with ThreadPoolExecutor(3) as pool:
        for k, r in d.items():
            candidates = [
                a
                for a in idx
                if stocks.get(k) == a[0]
                and "封面" not in a[3]
                and 0
                <= (date.fromisoformat(a[1]) - date.fromisoformat(r["sub"])).days
                <= 10
            ]
            if len(candidates) == 1:
                jobs[k] = pool.submit(check, cache, candidates[0], r["rate"])
        print("candidates", len(jobs), flush=True)
        out = {k: j.result() for k, j in jobs.items()}
    print("matched", sum(bool(r.get("match")) for r in out.values()))
    (ROOT / "notices.json.gz").write_bytes(
        gzip.compress(
            json.dumps(
                out, ensure_ascii=False, sort_keys=True, separators=(",", ":")
            ).encode(),
            mtime=0,
        )
    )


if __name__ == "__main__":
    run(Path(sys.argv[1]))
