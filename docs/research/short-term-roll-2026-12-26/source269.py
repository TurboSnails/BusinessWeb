"""Build L-269 daily panel from CFFEX archived monthly and December daily CSVs."""

import csv
import gzip
import hashlib
import json
import re
import subprocess
import sys
import time
import xml.etree.ElementTree as ET
from pathlib import Path
from zipfile import ZipFile

HERE = Path(__file__).resolve().parent
SOURCE = HERE.parent / "short-term-futures-basis-2026-12-26"
CFE = "http://www.cffex.com.cn/sj/"
FIELDS = [
    "合约代码",
    "今开盘",
    "最高价",
    "最低价",
    "成交量",
    "成交金额",
    "持仓量",
    "持仓变化",
    "今收盘",
    "今结算",
    "前结算",
]


def get(f, url):
    if not f.exists():
        time.sleep(0.6)
        b = subprocess.check_output(
            ["curl", "-fsSL", "--max-time", "30", "--retry", "2", url]
        )
        f.write_bytes(b)
    return f.read_bytes()


def parse(day, raw):
    it = csv.reader(raw.decode("gb18030").splitlines())
    assert [s.strip() for s in next(it)][:11] == FIELDS
    out = []
    for r in it:
        if r and re.fullmatch(r"I[FMHC]\d{4}", r[0].strip()):
            out.append([day] + [s.strip() for s in r[:11]])
    assert len(out) >= 12
    return sorted(out)


def extract(cache):
    cache.mkdir(parents=True, exist_ok=True)
    rows = []
    manifest = []
    for src in json.loads((SOURCE / "sources.json").read_text()):
        ym = src["ym"]
        if ym < "201810":
            continue
        path = cache / ("pub" + ym + ".zip")
        assert hashlib.sha256(get(path, src["url"])).hexdigest() == src["sha256"]
        with ZipFile(path) as z:
            for member in sorted(z.namelist()):
                leaf = Path(member).name
                if re.fullmatch(r"\d{8}_1.csv", leaf):
                    rows.extend(parse(leaf[:8], z.read(member)))
        manifest.append({"url": src["url"], "sha256": src["sha256"]})

    def extra(file, url):
        b = get(cache / file, url)
        manifest.append({"url": url, "sha256": hashlib.sha256(b).hexdigest()})
        return b

    xml = extra("202611-cal.xml", CFE + "jyrl/202611/index_6782.xml")
    end = {
        d.findtext("title").strip()[:2]: d.findtext("pubdate")
        for d in ET.fromstring(xml).findall("doc")
        if re.fullmatch(r"I[CFMH]2612最后交易日", d.findtext("title").strip())
    }
    assert len(end) == 4 and set(end.values()) == {"2026-12-18"}
    for i in [1, 2, 3, 4, 7, 8, 9, 10, 11, 14, 15, 16, 17, 18, 21]:
        day = f"202612{i:02d}"
        fn = day + "_1.csv"
        rows.extend(parse(day, extra(fn, CFE + f"hqsj/rtj/202612/{i:02d}/" + fn)))
    rows.sort()
    text = (
        "day,code,open,high,low,volume,turnover,oi,oi_change,close,settle,pre_settle\n"
        + "".join(",".join(r) + "\n" for r in rows)
    )
    (HERE / "contracts.csv.gz").write_bytes(gzip.compress(text.encode(), mtime=0))
    (HERE / "sources.json").write_text(json.dumps(manifest, indent=1) + "\n")
    print(len(rows), len(manifest))


if __name__ == "__main__":
    extract(Path(sys.argv[1]))
