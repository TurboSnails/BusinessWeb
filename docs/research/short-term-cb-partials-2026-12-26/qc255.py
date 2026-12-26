"""Independent daily price check of flagged intraday sessions, after the simulation."""

import json
import subprocess
import time

from input255 import HERE, m

# isort: split
from replay211 import check
from sources251 import market


def main():
    paths = m.read(HERE / "books.json.gz")
    flagged = {
        (o["code"], p["date"])
        for case, books in paths.items()
        if case.startswith("2023")
        for o in books["NMR"]["orders"]
        if o["status"] == "fill"
        for p in o["buys"] + o["sales"]
        if p["qc"] != "ok"
    }
    path = HERE / "daily.json"
    checks = m.read(path) if path.exists() else {}
    bars = m.read(HERE / "bars60.json.gz")
    q = market()[1]
    for k, d in sorted(flagged):
        name = k + "-" + d
        if name not in checks:
            symbol = ("sh" if k.startswith("11") else "sz") + k
            url = f"https://web.ifzq.gtimg.cn/appstock/app/kline/kline?param={symbol},day,{d},{d},640,"
            time.sleep(0.5)
            raw = subprocess.check_output(
                [
                    "curl",
                    "-fsSL",
                    "--compressed",
                    "--max-time",
                    "15",
                    "--retry",
                    "2",
                    url,
                ]
            )
            days = json.loads(raw)["data"][symbol]["day"]
            (row,) = [r for r in days if r[0] == d]
            checks[name] = {"url": url, "tencent": row[:6]}
        qc = check(60, k, d, bars[k]["days"][d], q[k][d])
        checks[name]["sina"] = qc
        r = checks[name]["tencent"]
        print(name, r[1], qc["op"], float(r[5]) * 10, qc["volume"], flush=True)
    m.write(path, checks)


if __name__ == "__main__":
    main()
