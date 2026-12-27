"""Archive the narrow Tencent windows for the concentration and adjustment checks."""

import json
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pandas as pd
import requests

ROOT = Path(__file__).resolve().parent


def get(r):
    sym = ("sh" if r.code.startswith("6") else "sz") + r.code
    url = f"https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param={sym},day,{r.record},{r.end},60,"
    for n in range(4):
        try:
            data = requests.get(url, timeout=12).json()["data"][sym]["day"]
            rows = [
                x[:3] + [x[6] if len(x) > 6 else None]
                for x in data
                if r.record <= x[0] <= r.end
            ]
            if rows:
                return r.code + "_" + r.ex, rows
        except (KeyError, TypeError, ValueError, requests.RequestException):
            pass
        time.sleep(1 + n)
    return r.code + "_" + r.ex, []


if __name__ == "__main__":
    z = pd.read_csv(ROOT / "priced.csv.gz", dtype={"code": str})
    rows = z[((z.state == "F") & z.high) | ((z.rawGross - z.gross).abs() > 1e-6)]
    with ThreadPoolExecutor(max_workers=3) as pool:
        data = dict(pool.map(get, rows.itertuples()))
    print(len(data), sum(bool(x) for x in data.values()))
    (ROOT / "tencent.json").write_text(
        json.dumps(data, ensure_ascii=False, indent=2) + "\n"
    )
