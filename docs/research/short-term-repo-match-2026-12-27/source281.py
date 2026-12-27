"""Archive public repo OHLC for 2/3/4 nominal calendar days."""

import gzip
import hashlib
import json
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
CODES = {
    "H2": "sh204002",
    "H3": "sh204003",
    "H4": "sh204004",
    "S2": "sz131811",
    "S3": "sz131800",
    "S4": "sz131809",
}
START = "2022-11-14"
END = "2026-12-18"


def save(name, obj):
    (HERE / name).write_bytes(
        gzip.compress(
            json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode(), mtime=0
        )
    )


def archive(folder):
    data = {}
    for n in ["2022", "2023", "2024", "2025", "2026", "60", "30", "15", "5", "240"]:
        for key, sym in CODES.items():
            if len(n) == 4:
                link = f"https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param={sym},day,{n}-01-01,{n}-12-31,640,"
            else:
                link = f"https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?symbol={sym}&scale={n}&ma=no&datalen=5000"
            path = folder / (sym + "_" + n)
            if not path.exists():
                time.sleep(1)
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
                        link,
                    ]
                )
                assert json.loads(raw)
                path.write_bytes(raw)
            raw = path.read_bytes()
            q = json.loads(raw)
            if len(n) == 4:
                rows = [r[:6] for r in q["data"][sym]["day"] if r[0][:4] == n]
            else:
                rows = [
                    [x[k] for k in ["day", "open", "close", "high", "low", "volume"]]
                    for x in q
                ]
            rows = [r for r in rows if START <= r[0][:10] <= END]
            data[key + "_" + n] = {
                "url": link,
                "sha": hashlib.sha256(raw).hexdigest(),
                "rows": rows,
            }
            print(key, n, len(rows), rows[0][0], rows[-1][0], flush=True)
    save("quotes.json.gz", data)


if __name__ == "__main__":
    cache = Path(sys.argv[1])
    cache.mkdir(exist_ok=True, parents=True)
    archive(cache)
