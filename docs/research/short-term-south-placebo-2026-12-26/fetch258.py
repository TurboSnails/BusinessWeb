"""Archive ETF observations and index trading dates, no constituent data."""

import csv
import gzip
import hashlib
import json
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from pathlib import Path

HERE = Path(__file__).resolve().parent
CACHE = Path("/tmp/L258")
CACHE.mkdir(exist_ok=True)
CODES = ["hk02800", "hkHSI", "sh000001", "sz399001"]
URL = "https://web.ifzq.gtimg.cn/appstock/app/kline/kline?param={code},day,{year}-01-01,{end},640"


def fetch(job):
    code, y = job
    stop = f"{y + 1}-12-31" if y < 2026 else "2026-11-27"
    url = URL.format(code=code, year=y, end=stop)
    dest = CACHE / f"{code}_{y}.json"
    if not dest.exists():
        time.sleep(0.45)
        raw = subprocess.check_output(
            ["curl", "-fsSL", "--retry", "3", "--max-time", "25", "--compressed", url]
        )
        assert json.loads(raw)["data"][code]["day"]
        dest.write_bytes(raw)
    raw = dest.read_bytes()
    rows = json.loads(raw)["data"][code]["day"]
    days = {}
    for d, o, c, h, l, v, *_ in rows:
        if str(y) <= d <= stop:
            assert d not in days
            days[d] = (
                [float(a) for a in (o, c, h, l, v)] if code == "hk02800" else float(v)
            )
    assert len(days) >= (200 if y == 2026 else 420), (code, y, len(days))
    return {
        "code": code,
        "url": url,
        "sha256": hashlib.sha256(raw).hexdigest(),
        "n": len(days),
    }, days


def save(name, records):
    with (HERE / name).open("w", newline="") as f:
        w = csv.DictWriter(f, list(records[0]), lineterminator="\n")
        w.writeheader()
        w.writerows(records)


def main():
    data = {k: {} for k in CODES}
    meta = []
    with ThreadPoolExecutor(3) as pool:
        for item, records in pool.map(
            fetch, [(k, y) for k in CODES for y in range(2000, 2027, 2)]
        ):
            data[item["code"]].update(records)
            meta.append(item)
    save("sources.csv", meta)
    for k, x in data.items():
        print(k, len(x), min(x), max(x))
    (HERE / "market.json.gz").write_bytes(
        gzip.compress(json.dumps(data, separators=(",", ":")).encode(), mtime=0)
    )
    divs = []
    for ex, _, _, v, *_ in json.loads((CACHE / "dividends.json").read_bytes()):
        d = datetime.strptime(ex, "%d %b %Y").date().isoformat()
        if "2000" <= d <= "2026-11-27":
            divs.append({"day": d, "amount": float(v)})
    save("dividends.csv", sorted(divs, key=lambda r: r["day"]))


def secondary():
    path = CACHE / "sina.csv"
    if not path.exists():
        import akshare

        akshare.stock_hk_hist_sina(symbol="02800", adjust="").to_csv(path, index=False)
    with path.open() as f:
        data = {
            r["date"]: [float(r[k]) for k in ["open", "close", "high", "low", "volume"]]
            for r in csv.DictReader(f)
            if "2000" <= r["date"] <= "2014-11-14"
        }
    (HERE / "sina.json.gz").write_bytes(
        gzip.compress(json.dumps(data, separators=(",", ":")).encode(), mtime=0)
    )


if __name__ == "__main__":
    main()
    secondary()
