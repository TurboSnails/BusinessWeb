"""Extract the two schedule rows. Do not use release surprises or prices."""

import hashlib
import json
import re
import subprocess
from datetime import date
from pathlib import Path

from bs4 import BeautifulSoup

HERE = Path(__file__).resolve().parent
URLS = [
    "https://www.stats.gov.cn/sj/fbrc/ljxxfb/202302/t20230222_1918257.html",
    "https://www.stats.gov.cn/sj/fbrc/ljxxfb/202302/t20230222_1918258.html",
    "https://www.stats.gov.cn/xxgk/sjfb/fbrcb/202210/t20221024_1889506.html",
    "https://www.stats.gov.cn/sj/fbrc/202302/t20230202_1897055.html",
    "https://www.stats.gov.cn/sj/fbrc/ljxxfb/202312/t20231226_1945787.html",
    "https://www.stats.gov.cn/xw/tjxw/tzgg/202412/t20241230_1957931.html",
    "https://www.stats.gov.cn/xw/tjxw/tzgg/202512/t20251224_1962137.html",
]


def parse(y, raw):
    soup = BeautifulSoup(raw.decode("utf-8"), "html.parser")
    a = re.search(r"(20\d\d)[年/](\d+)[月/](\d+)", soup.get_text())
    stamp = date(*map(int, a.groups())).isoformat()
    event = {}
    for tr in soup.select("tr"):
        z = ["".join(t.get_text().split()) for t in tr.select("td,th")]
        if len(z) != 14:
            continue
        typ = (
            "CPI"
            if "居民消费价格指数" in z[1]
            else "PMI"
            if "采购经理指数" in z[1]
            else None
        )
        if not typ:
            continue
        ds = []
        for month, s in enumerate(z[2:], 1):
            for day, wd in re.findall(
                r"(\d+)/([一二三四五六日天])", re.sub(r"注[45]", "", s)
            ):
                d = date(y, month, int(day))
                assert "一二三四五六日"[d.weekday()] == wd.replace("天", "日"), (d, wd)
                ds.append(d.isoformat())
        assert len(ds) == len(set(ds)) == 12 and ds == event.get(typ, ds)
        event[typ] = ds
    assert len(event) == 2
    return {"stamp": stamp, "events": event, "sha256": hashlib.sha256(raw).hexdigest()}


def main():
    cache = Path("/tmp/bw286")
    cache.mkdir(exist_ok=True)
    result = {}
    for y, url in enumerate(URLS, 2020):
        p = cache / url.split("/")[-1]
        if not p.exists():
            subprocess.run(
                [
                    "curl",
                    "-fsSL",
                    "--compressed",
                    "--max-time",
                    "30",
                    url,
                    "-o",
                    str(p),
                ],
                check=True,
            )
        result[y] = dict(url=url, **parse(y, p.read_bytes()))
    (HERE / "calendar.json").write_text(json.dumps(result, indent=2) + "\n")


if __name__ == "__main__":
    main()
