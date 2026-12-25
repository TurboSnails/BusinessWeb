"""Archive the exchange-traded benchmark. No web requests during replay."""

import csv
import json
import subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent
URL = "https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=sh511380,day,{},{},640,"


def fetch():
    rows = {}
    for year in range(2020, 2027, 2):
        start = max(f"{year}-01-01", "2020-04-07")
        end = min(f"{year + 1}-12-31", "2026-11-27")
        url = URL.format(start, end)
        raw = subprocess.check_output(
            ["curl", "--compressed", "-fsSL", "--retry", "3", "--max-time", "20", url]
        )
        bars = json.loads(raw)["data"]["sh511380"]["day"]
        print(start, end, len(bars), bars[0][:3], bars[-1][:3])
        for d, o, c, h, l, v, *_ in bars:
            assert start <= d <= end and d not in rows
            assert (
                float(v) > 0
                and 0 < float(l) <= float(o) <= float(h)
                and float(l) <= float(c) <= float(h)
            )
            rows[d] = (o, c, h, l, v)
    with (HERE / "511380.csv").open("w") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(["date", "open", "close", "high", "low", "volume"])
        w.writerows((k, *v) for k, v in sorted(rows.items()))


if __name__ == "__main__":
    fetch()
