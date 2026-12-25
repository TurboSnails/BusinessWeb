import gzip
import hashlib
import json
import re
import subprocess
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlencode

cache = Path("/tmp/L218")


def page(q, y, i):
    p = cache / f"{q}_{y}_{i}.json"
    if not p.exists():
        post = {
            "pageNum": i,
            "pageSize": 30,
            "column": "szse",
            "tabName": "fulltext",
            "plate": "",
            "stock": "",
            "category": "",
            "trade": "",
            "seDate": f"{y}-01-01~" + min(f"{y}-12-31", "2023-08-11"),
            "sortName": "",
            "sortType": "",
            "isHLtitle": "true",
            "searchkey": q,
        }
        time.sleep(1.3)
        b = subprocess.check_output(
            [
                "curl",
                "--max-time",
                "25",
                "--retry",
                "2",
                "--compressed",
                "-fsSL",
                "-A",
                "Mozilla/5.0",
                "-d",
                urlencode(post),
                "https://www.cninfo.com.cn/new/hisAnnouncement/query",
            ]
        )
        json.loads(b)
        p.write_bytes(b)
    return json.loads(p.read_bytes())


HERE = Path(__file__).resolve().parent
KEYS = ("调查通知书", "立案告知书")
END = "2023-08-11"


def read(file):
    raw = (HERE / file).read_bytes()
    return json.loads(gzip.decompress(raw) if file.endswith(".gz") else raw)


def write(file, x):
    b = (
        json.dumps(
            x,
            ensure_ascii=False,
            allow_nan=False,
            indent=None if file.endswith(".gz") else 2,
            default=float,
        )
        + "\n"
    ).encode()
    (HERE / file).write_bytes(gzip.compress(b, mtime=0) if file.endswith(".gz") else b)


def main():
    cache.mkdir(exist_ok=True, parents=True)
    out = []
    for y in range(2010, 2024):
        for q in KEYS:
            rows = []
            hashes = []
            for i in range(1, 100):
                z = page(q, y, i)
                if i == 1:
                    n = z["totalAnnouncement"]
                assert n == z["totalAnnouncement"]
                hashes.append(
                    hashlib.sha256(
                        (cache / f"{q}_{y}_{i}.json").read_bytes()
                    ).hexdigest()
                )
                for r in z["announcements"] or []:
                    date = (
                        datetime.fromtimestamp(
                            r["announcementTime"] / 1000, timezone(timedelta(hours=8))
                        )
                        .date()
                        .isoformat()
                    )
                    assert int(date[:4]) == y and date <= END
                    rows.append(
                        {
                            "code": r["secCode"],
                            "date": date,
                            "title": re.sub(r"</?em>|\s", "", r["announcementTitle"]),
                            "id": r["announcementId"],
                            "path": r["adjunctUrl"],
                        }
                    )
                if len(rows) >= n:
                    break
            assert len(rows) == n
            print(y, q, n, flush=True)
            out.append({"year": y, "q": q, "hashes": hashes, "rows": rows})
    write("titles.json.gz", out)


if __name__ == "__main__":
    main()
