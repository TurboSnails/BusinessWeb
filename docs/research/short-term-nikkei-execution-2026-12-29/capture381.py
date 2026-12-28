"""Preserve the final bar only, with calendar range and digest of each rolling response."""

import gzip
import hashlib
import json
import os
import subprocess
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
CACHE = Path(os.environ.get("L381_CACHE", "/tmp/bw381"))
CODES = ["513520", "513000", "513880", "159866"]


def get(symbol, m):
    url = f"https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?symbol={symbol}&scale={m}&ma=no&datalen=60000"
    file = CACHE / f"{symbol}_{m}.json"
    if not file.exists() or not file.stat().st_size:
        time.sleep(0.8)
        b = subprocess.check_output(
            ["curl", "-fsSL", "--compressed", "--max-time", "60", "--retry", "2", url]
        )
        assert json.loads(b)
        file.write_bytes(b)
    b = file.read_bytes()
    rows = json.loads(b)
    q = {}
    for r in rows:
        d = r["day"][:10]
        if not "2022-06-01" <= d <= "2026-11-27" or (
            m != 240 and not r["day"].endswith(" 15:00:00")
        ):
            continue
        assert d not in q
        h, l, p = [round(float(r[k]) * 1000) for k in ("high", "low", "close")]
        v = int(r["volume"])
        assert l <= p <= h and v >= 0
        q[d] = [l, h, p, v]
    return {"url": url, "sha256": hashlib.sha256(b).hexdigest(), "rows": q}


if __name__ == "__main__":
    CACHE.mkdir(exist_ok=True, parents=True)
    data = {
        c: {m: get(("sh" if c[0] == "5" else "sz") + c, m) for m in [240, 60, 15, 5]}
        for c in CODES
    }
    (HERE / "tape.json.gz").write_bytes(
        gzip.compress(json.dumps(data, separators=(",", ":")).encode(), mtime=0)
    )
