"""Retrieve only convertible bond bars. Keep order dates and coverage metadata."""

import hashlib
import json
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
AUDIT = HERE.parent / "short-term-newcb-audit-2026-12-25"
sys.path.insert(0, str(AUDIT))
from market196 import read, write

START = {60: "2023-09-16", 30: "2024-06-05", 15: "2025-09-15", 5: "2026-07-27"}
URL = "https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData"
CACHE = Path("/tmp/cb199/bars")


def fetch(job):
    scale, code, days = job
    symbol = ("sh" if code[:2] == "11" else "sz") + code
    url = f"{URL}?symbol={symbol}&scale={scale}&ma=no&datalen=5001"
    path = CACHE / (symbol + "_" + str(scale) + ".json")
    for delay in [0, 4, 10]:
        if delay:
            time.sleep(delay)
        try:
            if path.exists():
                raw = path.read_bytes()
            else:
                raw = subprocess.check_output(
                    ["curl", "--compressed", "--max-time", "25", "-fsSL", url]
                )
            z = json.loads(raw)
            if z is None or not isinstance(z, list):
                continue
            if not path.exists():
                path.write_bytes(raw)
            return {
                "rows": len(z),
                "first": z[0]["day"] if z else None,
                "last": z[-1]["day"] if z else None,
                "sha256": hashlib.sha256(raw).hexdigest(),
                "days": {
                    d: [
                        [
                            r["day"][11:16],
                            *[
                                float(r[k])
                                for k in ("open", "high", "low", "close", "volume")
                            ],
                        ]
                        for r in z
                        if r["day"][:10] == d
                    ]
                    for d in days
                },
            }
        except (ValueError, subprocess.CalledProcessError, KeyError):
            continue
    print("missing", job, flush=True)
    return {"error": "unavailable", "days": {d: [] for d in days}}


def main():
    CACHE.mkdir(parents=True, exist_ok=True)
    trades = read(AUDIT / "book.json.gz")["later"]["15"]["orders"]
    assert len(trades) == 117
    out = {}
    with ThreadPoolExecutor(3) as ex:
        for m, start in START.items():
            jobs = {}
            for v in trades:
                if v["date"] < start:
                    continue
                k = v["code"]
                if not list(CACHE.glob(f"??{k}_{m}.json")):
                    time.sleep(0.65)
                jobs[k] = ex.submit(fetch, (m, k, [v["entry"], v["end"]]))
            out[str(m)] = {k: t.result() for k, t in jobs.items()}
            print(
                m,
                len(jobs),
                sum(all(z["days"].values()) for z in out[str(m)].values()),
                flush=True,
            )
            write(HERE / "bars.json.gz", out)


if __name__ == "__main__":
    main()
