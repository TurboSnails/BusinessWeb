"""Download the exchange monthly daily bulletins. Store only IF/IC fact fields."""

import csv
import gzip
import hashlib
import json
import re
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from zipfile import ZipFile, is_zipfile

HERE = Path(__file__).resolve().parent
CACHE = Path("/tmp/L229")
URL = "http://www.cffex.com.cn/sj/historysj/{ym}/zip/{ym}.zip"
MONTHS = [
    f"{y}{m:02}"
    for y in range(2013, 2027)
    for m in range(1, 13)
    if "201304" <= f"{y}{m:02}" <= "202611"
]


def get(ym):
    p = CACHE / f"pub{ym}.zip"
    for delay in (0.4, 3, 8):
        if p.exists() and is_zipfile(p):
            break
        time.sleep(delay)
        subprocess.run(
            ["curl", "-fsSL", "--max-time", "30", URL.format(ym=ym), "-o", str(p)],
            check=False,
        )
    if not is_zipfile(p):
        raise ValueError(ym)
    return p


def extract(p):
    result = []
    with ZipFile(p) as z:
        for member in sorted(z.namelist()):
            if not re.fullmatch(r"\d{8}_1.csv", Path(member).name):
                continue
            day = Path(member).name[:8]
            data = csv.reader(z.read(member).decode("gb18030").splitlines())
            header = [x.strip() for x in next(data)]
            assert header[:11] == [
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
            ], (day, header)
            for r in data:
                if not r or not re.fullmatch(r"(IF|IC)\d{4}", r[0].strip()):
                    continue
                result.append([day, r[0].strip()] + [x.strip() for x in r[1:11]])
    return result


def main():
    CACHE.mkdir(exist_ok=True, parents=True)
    with ThreadPoolExecutor(3) as pool:
        paths = list(pool.map(get, MONTHS))
    out = [
        "day,code,open,high,low,volume,turnover,oi,oi_change,close,settle,pre_settle"
    ]
    manifest = []
    for month, p in zip(MONTHS, paths, strict=True):
        rows = extract(p)
        assert len(rows) > 0 and all(r[0].startswith(month) for r in rows)
        manifest.append(
            {
                "ym": month,
                "url": URL.format(ym=month),
                "n": len(rows),
                "sha256": hashlib.sha256(p.read_bytes()).hexdigest(),
            }
        )
        out.extend(",".join(r) for r in sorted(rows))
    (HERE / "contracts.csv.gz").write_bytes(
        gzip.compress(("\n".join(out) + "\n").encode(), mtime=0)
    )
    (HERE / "sources.json").write_text(json.dumps(manifest, indent=2) + "\n")
    print(len(manifest), len(out) - 1)


if __name__ == "__main__":
    main()
