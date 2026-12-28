"""Recover the missing Haitong H-share and check three dates series against a second feed."""

import gzip
import json
import time
from pathlib import Path

import requests

HERE = Path(__file__).resolve().parent
CHECK = ["06837", "00939", "01766", "03993"]
URL = "https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=hk{},day,{},{},640,"


def collect():
    out = []
    for c in CHECK:
        for year in range(2015, 2024):
            start = f"{year}-01-01" if year > 2015 else "2015-10-01"
            end = f"{year}-12-31" if year < 2023 else "2023-07-31"
            url = URL.format(c, start, end)
            for n in range(4):
                try:
                    data = requests.get(url, timeout=20).json()["data"]["hk" + c]["day"]
                    assert data and all(start <= r[0] <= end for r in data)
                    break
                except (ValueError, KeyError, OSError, AssertionError):
                    if n == 3:
                        raise
                    time.sleep(2**n)
            out.append(
                {"hk": c, "url": url, "rows": [[r[0], r[2], r[5]] for r in data]}
            )
            print(c, year, len(data), flush=True)
            time.sleep(0.2)
    (HERE / "check.json.gz").write_bytes(
        gzip.compress(json.dumps(out, separators=(",", ":")).encode(), mtime=0)
    )


if __name__ == "__main__":
    collect()
