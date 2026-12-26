"""Extract CFFEX Treasury contracts, pinning each monthly archive to L-229."""

import csv
import gzip
import hashlib
import json
import re
import subprocess
import sys
from decimal import Decimal
from pathlib import Path
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parent
MANIFEST = ROOT.parent / "short-term-futures-basis-2026-12-26/sources.json"


def build(cache):
    cache.mkdir(exist_ok=True, parents=True)
    rows = []
    days = set()
    sources = []
    for item in json.loads(MANIFEST.read_text()):
        ym = item["ym"]
        if not "201601" <= ym <= "202611":
            continue
        f = cache / f"pub{ym}.zip"
        if not f.exists():
            f.write_bytes(
                subprocess.check_output(
                    ["curl", "-fsSL", "--max-time", "45", "--retry", "2", item["url"]]
                )
            )
        assert hashlib.sha256(f.read_bytes()).hexdigest() == item["sha256"]
        before = len(rows)
        with ZipFile(f) as z:
            for name in sorted(z.namelist()):
                m = re.fullmatch(r"(\d{8})_1.csv", Path(name).name)
                if not m:
                    continue
                d = m[1]
                assert d not in days and d.startswith(ym)
                days.add(d)
                data = csv.reader(z.read(name).decode("gb18030").splitlines())
                assert [x.strip() for x in next(data)[:11]] == [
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
                n = 0
                for r in data:
                    if not r or not re.fullmatch(r"T[SFL]?\d{4}", r[0].strip()):
                        continue
                    vol = int(r[4])
                    values = []
                    for i in (1, 2, 3, 8, 9, 10):
                        num = (
                            Decimal(r[i])
                            if r[i].strip() not in ("--", "", "null")
                            else Decimal(0)
                        )
                        assert num * 1000 == int(num * 1000), (d, r)
                        values.append(int(num * 1000))
                    rows.append([d, r[0].strip(), vol, int(r[6]), *values])
                    n += 1
                assert n >= 6, (d, n)
        sources.append(
            {
                **{k: item[k] for k in ("ym", "url", "sha256")},
                "rows": len(rows) - before,
            }
        )
    assert len(sources) == 131
    text = "date,code,vol,oi,open,high,low,close,settle,prev\n" + "".join(
        ",".join(map(str, r)) + "\n" for r in sorted(rows)
    )
    (ROOT / "treasury.csv.gz").write_bytes(gzip.compress(text.encode(), mtime=0))
    (ROOT / "sources.json").write_text(json.dumps(sources, indent=1) + "\n")
    print(len(days), len(rows), len(sources))


if __name__ == "__main__":
    build(Path(sys.argv[1]))
