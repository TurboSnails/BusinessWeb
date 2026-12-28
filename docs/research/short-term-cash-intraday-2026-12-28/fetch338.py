"""Freeze unadjusted trade bars and second-source daily candles; no future distributions."""

import gzip
import hashlib
import json
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import requests

HERE = Path(__file__).resolve().parent
CODES = ["511990", "511880"]
SINA = "https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?symbol=sh{}&scale={}&ma=no&datalen=5000"
QQ = "https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=sh{},day,{}, {},640,".replace(
    " ", ""
)


def grab(task):
    path, c, k, url = task
    f = path / (c + "_" + k)
    for n in range(4):
        try:
            if not f.exists():
                res = requests.get(url, timeout=24)
                res.raise_for_status()
                assert res.json()
                f.write_bytes(res.content)
            data = json.loads(f.read_bytes())
            if k.startswith("qq"):
                rows = [r[:6] for r in data["data"]["sh" + c]["day"]]
            else:
                rows = [
                    [r[v] for v in ["day", "open", "close", "high", "low", "volume"]]
                    for r in data
                ]
            print(c, k, len(rows), rows[0][0], rows[-1][0], flush=True)
            return c + "_" + k, {
                "url": url,
                "sha": hashlib.sha256(f.read_bytes()).hexdigest(),
                "rows": [r for r in rows if "2022-11-01" <= r[0][:10] <= "2026-12-22"],
            }
        except Exception as exc:
            if n == 3:
                print(c, k, str(exc)[:90])
                raise
            time.sleep(2)


def main(cache):
    cache.mkdir(exist_ok=True, parents=True)
    tasks = []
    for c in CODES:
        for k in ["60", "30", "5", "240"]:
            tasks.append((cache, c, k, SINA.format(c, k)))
        for start, end in [
            ("2022-11-01", "2023-12-31"),
            ("2024-01-01", "2025-12-31"),
            ("2026-01-01", "2026-12-22"),
        ]:
            tasks.append((cache, c, "qq" + start[:4], QQ.format(c, start, end)))
    with ThreadPoolExecutor(4) as pool:
        data = dict(pool.map(grab, tasks))
    (HERE / "quotes.json.gz").write_bytes(
        gzip.compress(json.dumps(data, separators=(",", ":")).encode(), mtime=0)
    )


if __name__ == "__main__":
    main(Path(sys.argv[1]))
