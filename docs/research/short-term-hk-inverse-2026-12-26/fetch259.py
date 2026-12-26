"""Collect unadjusted product quotes in Hong Kong local time."""

import csv
import gzip
import hashlib
import json
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
OLD = HERE.parent / "short-term-south-holidays-2026-12-26"
CACHE = Path("/tmp/L259")
CACHE.mkdir(exist_ok=True)
TZ = timezone(timedelta(hours=8))
START = {"7300": "2017-03-14", "7500": "2019-05-28", "HSI": "2017-01-01"}
END = "2026-11-27"


def write(name, rows):
    with (HERE / name).open("w", newline="") as f:
        w = csv.DictWriter(f, list(rows[0]), lineterminator="\n")
        w.writeheader()
        w.writerows(rows)


def archive(name, obj):
    (HERE / name).write_bytes(
        gzip.compress(
            json.dumps(obj, allow_nan=False, separators=(",", ":")).encode(), mtime=0
        )
    )


def get(name, url):
    path = CACHE / name
    if not path.exists():
        time.sleep(0.45)
        raw = subprocess.check_output(
            [
                "curl",
                "-fsSL",
                "--compressed",
                "--max-time",
                "25",
                "--retry",
                "2",
                "-A",
                "Mozilla/5.0",
                url,
            ]
        )
        assert json.loads(raw)
        path.write_bytes(raw)
    raw = path.read_bytes()
    return json.loads(raw), {
        "file": name,
        "source": url,
        "sha256": hashlib.sha256(raw).hexdigest(),
    }


def tencent(job):
    k, y = job
    code = "hk" + ("0" + k if k != "HSI" else k)
    stop = END if y >= 2025 else f"{y + 1}-12-31"
    url = f"https://web.ifzq.gtimg.cn/appstock/app/kline/kline?param={code},day,{y}-01-01,{stop},640"
    z, source = get(f"tx{k}-{y}.json", url)
    rows = {
        d: list(map(float, [o, c, h, l, v]))
        for d, o, c, h, l, v, *_ in z["data"][code]["day"]
        if str(y) <= d <= stop and d >= START[k]
    }
    return k, rows, source


def yahoo(k):
    url = f"https://query1.finance.yahoo.com/v8/finance/chart/{k}.HK?interval=1d&period1=1483142400&period2=1795910400&events=div%2Csplits"
    z, source = get(f"yh{k}.json", url)
    x = z["chart"]["result"][0]
    q = x["indicators"]["quote"][0]
    print(k, x["meta"]["symbol"], str(x.get("events", {}))[:130])
    out = {}
    for i, t in enumerate(x["timestamp"]):
        d = datetime.fromtimestamp(t, TZ).date().isoformat()
        if START[k] <= d <= END:
            out[d] = [q[col][i] for col in ("open", "close", "high", "low", "volume")]
    return out, source


def sina(k):
    path = CACHE / f"sina{k}.csv"
    if not path.exists():
        import akshare

        a = akshare.stock_hk_hist_sina(symbol="0" + k, adjust="")
        a.to_csv(path, index=False)
    with path.open() as f:
        rows = {
            r["date"]: [
                float(r[col]) if r[col] else None
                for col in ("open", "close", "high", "low", "volume")
            ]
            for r in csv.DictReader(f)
            if START[k] <= r["date"] <= END
        }
    return rows, {
        "file": path.name,
        "source": f"AKShare stock_hk_hist_sina 0{k} unadjusted",
        "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
    }


def main():
    data = {k: {"tx": {}} for k in START}
    meta = []
    with ThreadPoolExecutor(3) as pool:
        for k, rows, source in pool.map(
            tencent,
            [(code, y) for code in START for y in range(int(START[code][:4]), 2026, 2)],
        ):
            assert rows and not rows.keys() & data[k]["tx"].keys()
            data[k]["tx"].update(rows)
            meta.append(source)
    for k in ("7300", "7500"):
        for name, fn in [("sina", sina), ("yh", yahoo)]:
            data[k][name], src = fn(k)
            meta.append(src)
    for k, p in data.items():
        for name, a in p.items():
            print(k, name, len(a), min(a), max(a))
    archive("quotes.json.gz", data)
    write("sources.csv", meta)


if __name__ == "__main__":
    main()
