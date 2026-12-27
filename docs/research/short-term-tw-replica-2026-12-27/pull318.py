"""Snapshot raw TWSE public responses to a local cache, no future price reads."""

import json
import subprocess
import sys
import time
from pathlib import Path

ROOT = "https://www.twse.com.tw/"
SOURCES = {
    "ex": "rwd/zh/exRight/TWT49U?startDate=20250701&endDate=20251231&response=json",
    "cal": "exchangeReport/STOCK_DAY?response=json&date={d}&stockNo=0050",
    "p": "rwd/zh/afterTrading/MI_INDEX?type=ALLBUT0999&date={d}&response=json",
    "f": "rwd/zh/fund/T86?selectType=ALLBUT0999&date={d}&response=json",
}
NEXT = 0


def get(cache, k, d=""):
    global NEXT
    p = cache / (k + d)
    if p.exists():
        return json.loads(p.read_bytes())
    for n in range(3):
        time.sleep(max(0, NEXT - time.monotonic()))
        NEXT = time.monotonic() + 3.6
        url = ROOT + SOURCES[k].format(d=d)
        r = subprocess.run(
            ["curl", "-fsSL", "--compressed", "--max-time", "24", url],
            check=False,
            capture_output=True,
        )
        try:
            x = json.loads(r.stdout)
            if x["stat"] != "OK" or (d and x["date"] != d):
                raise ValueError(x["stat"])
            p.write_bytes(r.stdout)
            print(time.strftime("%H:%M:%S"), k, d, len(r.stdout), flush=True)
            return x
        except (ValueError, KeyError) as exc:
            print("unavailable", k, d, str(exc)[:75], r.stderr[:80], flush=True)
            time.sleep((n + 1) * 6)
    raise RuntimeError((k, d))


def main(cache):
    cache.mkdir(parents=True, exist_ok=True)
    days = []
    for m in range(7, 13):
        z = get(cache, "cal", f"2025{m:02}01")
        assert "0050" in z["title"]
        days.extend("2025" + r[0][4:6] + r[0][-2:] for r in z["data"])
    print("days", len(days), flush=True)
    assert len(days) > 100 and days == sorted(set(days))
    get(cache, "ex")
    for d in days:
        for k in ["p", "f"]:
            get(cache, k, d)


if __name__ == "__main__":
    main(Path(sys.argv[1]))
