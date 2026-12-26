"""Build a local archive by calendar, not by return or realized fill quality."""

import csv
import gzip
import json
import subprocess
import sys
import time
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from pathlib import Path

HERE = Path(__file__).resolve().parent
P = HERE.parent
ORIG = P / "short-term-cb-partials-2026-12-26"
DAILY = P / "short-term-cb-book-2026-12-25" / "511380.csv"
ORIG_M = P / "short-term-cb-index-2026-12-25" / "orders.json.gz"
URL = "https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData"
CACHE = Path("/tmp/L262")
ETF = "511380"
BOOKS = ("NMR", "NR")


def read(file):
    return json.loads(gzip.decompress(file.read_bytes()))


def dump(name, obj):
    b = json.dumps(
        obj, ensure_ascii=False, allow_nan=False, separators=(",", ":")
    ).encode()
    (HERE / name).write_bytes(gzip.compress(b, mtime=0))


def save(name, rows):
    with (HERE / name).open("w", newline="") as f:
        w = csv.DictWriter(f, list(rows[0]), lineterminator="\n")
        w.writeheader()
        w.writerows(rows)


def load(path):
    with path.open() as f:
        return list(csv.DictReader(f))


def roster():
    ref = read(ORIG_M)["M1P"]
    jobs = defaultdict(set)
    matches = {}
    for name, bb in read(ORIG / "books.json.gz").items():
        s = name.split("_")[1]
        for book in BOOKS:
            for r in bb[book]["orders"]:
                if r["status"] != "fill":
                    continue
                dates = {a["date"] for a in r["buys"] + r["sales"]}
                jobs[s, ETF].update(dates)
                if r["leg"] == "M":
                    k = r["code"]
                    peers = ref[r["target"]]["matches"][k]
                    assert len(set(peers)) == 3 and k not in peers
                    assert matches.setdefault(k, peers) == peers
                    for j in peers:
                        jobs[s, j].update(dates)
    return jobs, matches


def download(job):
    (s, k), dates = job
    symbol = ("sh" if k.startswith("11") or k == ETF else "sz") + k
    file = f"{symbol}_{s}.json"
    a = Path("/tmp/cb199/bars") / file
    dest = a if a.exists() and k != ETF else CACHE / file
    link = f"{URL}?symbol={symbol}&scale={s}&ma=no&datalen=5001"
    if not dest.exists():
        time.sleep(0.5)
        raw = subprocess.check_output(
            ["curl", "--compressed", "--max-time", "30", "-fsSL", "--retry", "2", link]
        )
        assert json.loads(raw)
        dest.write_bytes(raw)
    raw = dest.read_bytes()
    quotes = json.loads(raw)
    days = {d: [] for d in sorted(dates)}
    for row in quotes:
        d = row["day"][:10]
        if d in days:
            days[d].append(
                [
                    row["day"][11:16],
                    *[
                        float(row[c])
                        for c in ("open", "high", "low", "close", "volume")
                    ],
                ]
            )
    return f"{s}-{k}", {"url": link, "sha256": sha256(raw).hexdigest(), "days": days}


def analyse():
    sys.path.insert(0, str(ORIG))
    from input255 import DS
    from replay211 import check, labels, market
    from select254 import calendar

    assert DS[-1] == "2026-11-27"
    q = market()[1]
    etf = {r["date"]: r for r in load(DAILY)}
    out = []
    for key, v in read(HERE / "bars.json.gz").items():
        scale, k = key.split("-")
        s = int(scale)
        for d, rows in v["days"].items():
            if k == ETF:
                r = etf[d]
                x = (float(r["open"]), float(r["close"]), 100 * float(r["volume"]))
            else:
                x = q[k].get(d)
            if x:
                z = check(s, k, d, rows, x)
                status = z["status"]
                ratio = z["ratio"]
                if k == ETF and status == "ok" and abs(rows[-1][4] - x[1]) > 0.001001:
                    status = "close"
            else:
                status = "no_daily"
                ratio = ""
            out.append(
                {
                    "scale": s,
                    "code": k,
                    "day": d,
                    "n": len(rows),
                    "status": status,
                    "ratio": ratio,
                    "labels": [r[0] for r in rows if r[0] <= "15:00"] == labels(s),
                    "daily_open": x[0] if x else "",
                    "daily_close": x[1] if x else "",
                    "daily_vol": x[2] if x else "",
                }
            )
    save("checks.csv", out)
    print(Counter((x["code"] == ETF, x["status"]) for x in out))
    bonds = {
        r["code"]
        for b in read(ORIG / "books.json.gz").values()
        for a in BOOKS
        for r in b[a]["orders"]
        if r["status"] == "fill"
    } | {r["code"] for r in out if r["code"] != ETF}
    dates = calendar()
    print("coupon schedule missing", bonds - {r["code"] for r in dates})
    save(
        "coupons.csv",
        [
            r
            for r in dates
            if r["code"] in bonds and not r["maturity"] and r["ex"] >= "2023-09-18"
        ],
    )


def main():
    jobs, matches = roster()
    CACHE.mkdir(exist_ok=True)
    with ThreadPoolExecutor(3) as pool:
        bars = dict(pool.map(download, sorted(jobs.items())))
    dump("bars.json.gz", bars)
    (HERE / "peers.json").write_text(
        json.dumps(matches, sort_keys=True, indent=2) + "\n"
    )
    sys.path.insert(0, str(P / "short-term-cb-coupon-2026-12-26"))
    analyse()


if __name__ == "__main__":
    main()
