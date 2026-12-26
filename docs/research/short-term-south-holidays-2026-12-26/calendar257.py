"""Reconstruct full-day suspensions from exchange notices, without using flow amounts."""

import csv
import hashlib
import html
import re
import subprocess
from datetime import date
from pathlib import Path

HERE = Path(__file__).resolve().parent
CACHE = Path("/tmp/L257")
ANNUAL = [
    "c_20161222_4218752.shtml",
    "c_20171222_4438523.shtml",
    "c_20181221_4697264.shtml",
    "c_20191220_4969624.shtml",
    "c_20201224_5287208.shtml",
    "c_20211220_5663060.shtml",
    "c_20221227_5714463.shtml",
    "c_20231226_5733940.shtml",
    "c_20241223_10767112.shtml",
    "c_20251222_10802519.shtml",
]
NOTICES = "https://www.sse.com.cn/services/hkexsc/disclo/announ/c/"
MEDIA = "https://www.sse.com.cn/aboutus/mediacenter/hotandd/c/"
REVISIONS = {
    "c_20190418_4771375.shtml": "劳动节",
    "c_20200127_4991579.shtml": "春节",
    "c_20230421_5720478.shtml": "劳动节",
    "c_20230615_5722606.shtml": "端午节",
    "c_20230921_5726931.shtml": "中秋节、国庆节",
}


def write(name, items):
    with (HERE / name).open("w", newline="") as f:
        w = csv.DictWriter(f, list(items[0]), lineterminator="\n")
        w.writeheader()
        w.writerows(items)


def fetch(key):
    path = CACHE / key
    prefix = MEDIA if key.startswith("c_20200127") else NOTICES
    if not path.exists():
        CACHE.mkdir(exist_ok=True)
        path.write_bytes(
            subprocess.check_output(
                ["curl", "-fsSL", "--compressed", "--retry", "2", prefix + key]
            )
        )
    raw = path.read_bytes()
    parts = re.findall("<p[^>]*>(.*?)</p>", raw.decode(), re.DOTALL)
    norm = [re.sub(r"<[^>]*>|（星期.）|\s", "", html.unescape(t)) for t in parts]
    return {
        "published": date.fromisoformat(key[2:10]).isoformat(),
        "url": prefix + key,
        "sha256": hashlib.sha256(raw).hexdigest(),
    }, norm


def main():
    out = []
    for key in ANNUAL + list(REVISIONS):
        source, paras = fetch(key)
        year = int(key[2:6]) + (key in ANNUAL)
        for s in paras:
            if "不提供港股通服务" not in s:
                continue
            if key in REVISIONS:
                label = REVISIONS[key]
            elif "：" in s:
                label = s.split("：")[0].split("）")[-1]
            elif key in ("c_20181221_4697264.shtml", "c_20211220_5663060.shtml"):
                label = "岁末"
            else:
                continue
            segment = s.split("不提供")[0]
            if "下午" in segment:
                continue  # half-days are still trading sessions
            d = [
                date(year - (label == "岁末"), int(m), int(k)).isoformat()
                for m, k in re.findall(r"(\d+)月(\d+)日", segment)
            ]
            assert 1 <= len(d) <= 2
            if key in REVISIONS:
                old = [
                    r
                    for r in out
                    if r["holiday"] == label and r["start"][:4] == str(year)
                ]
                assert len(old) == 1
                old[0]["status"] = "superseded"
            out.append(
                dict(holiday=label, start=d[0], end=d[-1], status="active", **source)
            )
    write("calendar.csv", out)


if __name__ == "__main__":
    main()
