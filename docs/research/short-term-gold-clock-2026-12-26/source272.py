"""Parse saved SGE and Sina histories, preserving Shanghai local dates."""

import gzip
import hashlib
import json
import subprocess
import sys
import time
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path

ROOT = Path(__file__).resolve().parent
FIRST = "2019-09-16"
END = "2026-11-27"
CODES = ("518880", "518800")
HOUR = "https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?symbol=sh{}&scale=60&ma=no&datalen=5000"


def cents(x, k=100):
    p = Decimal(str(x)) * k
    assert int(p) == p and p > 0
    return int(p)


def local(ms):
    return (
        datetime.fromtimestamp(ms / 1000, tz=timezone(timedelta(hours=8)))
        .date()
        .isoformat()
    )


def main(cache):
    cache.mkdir(parents=True, exist_ok=True)
    sources = {}

    def get(key, url, post=False):
        p = cache / (key + ".json")
        if not p.exists():
            time.sleep(0.5)
            r = subprocess.check_output(
                [
                    "curl",
                    "-fsSL",
                    "--compressed",
                    "--max-time",
                    "30",
                    "--retry",
                    "2",
                    *(["-d", "instid=Au99.99"] if post else []),
                    url,
                ]
            )
            assert json.loads(r)
            p.write_bytes(r)
        b = p.read_bytes()
        sources[key] = {
            "url": url,
            "method": "POST instid=Au99.99" if post else "GET",
            "sha256": hashlib.sha256(b).hexdigest(),
        }
        return json.loads(b)

    fix = get("DayilyJzj", "https://www.sge.com.cn/graph/DayilyJzj", True)["wp"]
    cash = get("Dailyhq", "https://www.sge.com.cn/graph/Dailyhq", True)["time"]
    prices = {}
    for t, v in fix:
        d = local(t)
        if FIRST <= d <= END:
            assert d not in prices
            prices[d] = [cents(v), None]
    for d, _, c, l, h in cash:
        if FIRST <= d <= END:
            assert l <= c <= h and prices[d][1] is None
            prices[d][1] = cents(c)
    hourly = {}
    for code in CODES:
        data = get(code, HOUR.format(code))
        out = {}
        for row in data:
            d, t = row["day"].split()
            if d <= END:
                assert t not in out.setdefault(d, {})
                out[d][t] = [
                    cents(row[k], 1000) for k in ["open", "high", "low", "close"]
                ] + [int(row["volume"])]
        hourly[code] = out
    text = "day,shau_pm_cents,au9999_close_cents\n" + "".join(
        f"{d},{a},{b or ''}\n" for d, (a, b) in sorted(prices.items())
    )
    (ROOT / "sge.csv").write_text(text)
    (ROOT / "sina.json.gz").write_bytes(
        gzip.compress(json.dumps(hourly, separators=(",", ":")).encode(), mtime=0)
    )
    (ROOT / "sources.json").write_text(json.dumps(sources, indent=2) + "\n")
    print(
        len(prices),
        sum(b is not None for a, b in prices.values()),
        [len(v) for v in hourly.values()],
    )


if __name__ == "__main__":
    main(Path(sys.argv[1]))
