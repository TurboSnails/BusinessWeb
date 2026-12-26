"""Quote QA and descriptive contributions. No re-selection of signals."""

import hashlib
import json
import subprocess
from datetime import UTC, datetime
from statistics import mean

from calendar257 import CACHE, HERE, write
from study257 import episodes, flows, market, windows

YURL = "https://query1.finance.yahoo.com/v8/finance/chart/2800.HK?interval=1d&period1=1483142400&period2=1795910400&events=div%2Csplits"
TURL = "https://web.ifzq.gtimg.cn/appstock/app/kline/kline?param=hk02800,day,{y}-01-01,{y}-12-31,640"


def fetch(name, url, manifest):
    path = CACHE / name
    if not path.exists():
        CACHE.mkdir(exist_ok=True)
        path.write_bytes(
            subprocess.check_output(
                [
                    "curl",
                    "-fsSL",
                    "--compressed",
                    "--retry",
                    "2",
                    "-A",
                    "Mozilla/5.0",
                    url,
                ]
            )
        )
    blob = path.read_bytes()
    manifest.append({"url": url, "sha256": hashlib.sha256(blob).hexdigest()})
    return json.loads(blob)


def day(t):
    return datetime.fromtimestamp(t, UTC).date().isoformat()


def check():
    m = market()
    es = episodes(m, flows())
    manifest = []
    yahoo = fetch("yahoo.json", YURL, manifest)["chart"]["result"][0]
    tx = {}
    for y in range(2017, 2027):
        data = fetch(f"tx{y}.json", TURL.format(y=y), manifest)["data"]["hk02800"][
            "day"
        ]
        for d, o, c, _, _, v, *_ in data:
            if str(y) == d[:4] and d <= m[-1]["day"]:
                tx[d] = (float(o), float(c), float(v))
    q = yahoo["indicators"]["quote"][0]
    yh = {
        day(t): (round(q["open"][i], 3), round(q["close"][i], 3), q["volume"][i])
        for i, t in enumerate(yahoo["timestamp"])
        if q["open"][i] is not None
    }
    assert {
        day(a["date"]): a["amount"] for a in yahoo["events"]["dividends"].values()
    } == {x["day"]: x["div"] for x in m if x["div"]}
    endpoints = set()
    for e in es:
        for i, j, k in windows(e).values():
            endpoints.update([(i, k), (j, "close")])
    diffs = []
    for label, src in [("Tencent", tx), ("Yahoo", yh)]:
        for i, x in enumerate(m):
            d = x["day"]
            data = src.get(d, (None, None, None))
            for col, k in enumerate(["open", "close"]):
                if data[col] != x[k]:
                    diffs.append(
                        {
                            "day": d,
                            "field": k,
                            "original": x[k],
                            "provider": label,
                            "value": data[col],
                            "volume": data[2],
                            "endpoint": (i, k) in endpoints,
                        }
                    )
    write("quote_differences.csv", diffs)
    write("sources.csv", manifest)
    for label, src in [("Tencent", tx), ("Yahoo", yh)]:
        issues = [r for r in diffs if r["provider"] == label]
        print(
            label,
            "extra",
            sorted(set(src) - {x["day"] for x in m}),
            len(issues),
            "endpoints",
            sum(r["endpoint"] for r in issues),
            "zero vol",
            sum(r["volume"] == 0 for r in issues),
        )
    print("unique endpoints", len(endpoints))


def concentration():
    import csv

    with (HERE / "orders.csv").open() as f:
        orders = list(csv.DictReader(f))
    with (HERE / "episodes.csv").open() as f:
        holidays = {x["R"]: x["holiday"] for x in csv.DictReader(f)}
    out = []
    for rule in "ABCDE":
        x = [r for r in orders if r["rule"] == rule]
        for label in ["春节", "其他"] + sorted({r["buy"][:4] for r in x}):
            g = [
                r
                for r in x
                if ("春节" if holidays[r["R"]] == "春节" else "其他") == label
                or r["buy"][:4] == label
            ]
            out.append(
                {
                    "rule": rule,
                    "group": label,
                    "n": len(g),
                    "net": mean(float(r["net"]) for r in g),
                    "diff": mean(float(r["diff"]) for r in g),
                }
            )
    write("contributions.csv", out)


if __name__ == "__main__":
    check()
    concentration()
