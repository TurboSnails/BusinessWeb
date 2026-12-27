"""Snapshots of mainland benchmark indices and ETF day bars through 2026-11."""

import gzip
import hashlib
import json
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
SYMBOLS = {
    "IH": ("000016", "510050", 300),
    "IF": ("000300", "510300", 300),
    "IC": ("000905", "510500", 200),
    "IM": ("000852", "512100", 200),
}


def get(req):
    c, y = req
    symbol = "sh" + c
    url = (
        f"https://web.ifzq.gtimg.cn/appstock/app/newfqkline/get?param={symbol},day,{y}-01-01,{y + 1}-12-31,640,"
        if y
        else f"https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?symbol={symbol}&scale=240&ma=no&datalen=5000"
    )
    file = cache / f"{c}_{y}"
    if not file.exists():
        time.sleep(0.35)
        raw = subprocess.check_output(
            ["curl", "-fsSL", "--compressed", "--max-time", "60", "--retry", "2", url]
        )
        assert json.loads(raw)
        file.write_bytes(raw)
    raw = file.read_bytes()
    data = json.loads(raw)
    if y:
        r = data["data"][symbol]["day"]
        bars = {
            d: [float(s) for s in row[:5]] for d, *row in r if y <= int(d[:4]) <= y + 1
        }
    else:
        bars = {
            r["day"]: [float(r[k]) for k in ["open", "close", "high", "low", "volume"]]
            for r in data
        }
    return (
        c,
        y,
        url,
        hashlib.sha256(raw).hexdigest(),
        {
            d.replace("-", ""): v
            for d, v in bars.items()
            if "2018-10-08" <= d <= "2026-11-27"
        },
    )


if __name__ == "__main__":
    cache = Path(sys.argv[1])
    cache.mkdir(exist_ok=True, parents=True)
    jobs = [
        (c, y)
        for a, b, m in SYMBOLS.values()
        for c in [a, b]
        for y in [0, 2018, 2020, 2022, 2024, 2026]
    ]
    out = {"urls": [], "sina": {}, "tencent": {}}
    with ThreadPoolExecutor(max_workers=4) as pool:
        for c, y, url, h, bars in pool.map(get, jobs):
            out["urls"].append([url, h])
            hist = out["tencent" if y else "sina"].setdefault(c, {})
            assert not set(bars) & set(hist)
            hist.update(bars)
    (HERE / "market.json.gz").write_bytes(
        gzip.compress(json.dumps(out, separators=(",", ":")).encode(), mtime=0)
    )
    for c, b in out["tencent"].items():
        s = out["sina"][c]
        print(
            c,
            len(b),
            len(s),
            sum(b[d][:4] != s[d][:4] for d in b.keys() & s.keys()),
            next(iter(b.items())),
            next(iter(s.items())),
        )
