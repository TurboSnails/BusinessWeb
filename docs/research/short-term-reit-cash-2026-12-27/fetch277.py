"""Snapshot of unadjusted intraday REIT bars. Uses only data through the daily panel end."""

import gzip
import hashlib
import json
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DAILY = ROOT.parent / "short-term-reit-2026-12-27/panel.json.gz"
URL = "https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?symbol={}&scale=60&ma=no&datalen=5000"


def get(c):
    path = cache / (c + ".json")
    if not path.exists():
        time.sleep(0.4)
        data = subprocess.check_output(
            [
                "curl",
                "-fsSL",
                "--compressed",
                "--connect-timeout",
                "6",
                "--max-time",
                "90",
                "--retry",
                "2",
                URL.format(("sh" if c.startswith("5") else "sz") + c),
            ]
        )
        if not isinstance(json.loads(data), (list, type(None))):
            raise ValueError(c)
        path.write_bytes(data)
    blob = path.read_bytes()
    bars = {}
    for row in json.loads(blob) or []:
        d, h = row["day"].split()
        if d > end:
            continue
        prices = [Decimal(row[key]) * 1000 for key in ("open", "high", "low", "close")]
        assert all(x == int(x) for x in prices)
        bars.setdefault(d, {})
        assert h not in bars[d]
        bars[d][h] = [*map(int, prices), int(row["volume"])]
    return c, bars, hashlib.sha256(blob).hexdigest()


if __name__ == "__main__":
    cache = Path(sys.argv[1])
    cache.mkdir(exist_ok=True, parents=True)
    panel = json.loads(gzip.decompress(DAILY.read_bytes()))
    end = panel["days"][-1]
    five = "--five" in sys.argv
    codes = sorted(panel["tape"])
    if five:
        cache = cache / "five"
        cache.mkdir(exist_ok=True)
        URL = URL.replace("scale=60", "scale=5")
        codes = sorted({c for c, _, pub, reg, ex, *_ in panel["events"]})
    with ThreadPoolExecutor(max_workers=4) as pool:
        data = list(pool.map(get, codes))
    out = {
        "url": URL,
        "end": end,
        "hashes": {c: h for c, b, h in data},
        "bars": {c: b for c, b, h in data},
    }
    if five:
        for c in codes:
            dates = {x[4] for x in panel["events"] if x[0] == c}
            out["bars"][c] = {d: bar for d, bar in out["bars"][c].items() if d in dates}
    (ROOT / ("five.json.gz" if five else "hours.json.gz")).write_bytes(
        gzip.compress(json.dumps(out, separators=(",", ":")).encode(), mtime=0)
    )
    print(len(data), sum(len(b) for _, b, _ in data), [c for c, b, h in data if not b])
