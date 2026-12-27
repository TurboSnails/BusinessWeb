"""Snapshot SHFE trades by natural date. Only the calendar comes from CFFEX."""

import csv
import gzip
import hashlib
import itertools
import json
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from pathlib import Path

P = Path(__file__).resolve().parent
CAL = P.parent / "short-term-futures-basis-2026-12-26/contracts.csv.gz"
sys.path.insert(0, str(P.parent / "short-term-cny-quotes-2026-12-28"))

from fetch326 import REPO, REV, get

SHFE = "https://www.shfe.com.cn/data/tradedata/future/dailydata/kx{}.dat"
PRODUCTS = ("AU", "AG")


def dates():
    with gzip.open(CAL, "rt") as f:
        days = sorted(
            {
                r["day"]
                for r in csv.DictReader(f)
                if "20151231" <= r["day"] <= "20250630"
            }
        )
    return days


def month(d):
    y, m = int(d[2:4]), int(d[4:6])
    return str(y + int(m >= 11)) + ("12" if 5 <= m <= 10 else "06")


def save(name, r):
    (P / name).write_bytes(
        gzip.compress(
            json.dumps(
                r, separators=(",", ":"), sort_keys=True, allow_nan=False
            ).encode(),
            mtime=0,
        )
    )


def fetch(cache):
    cache.mkdir(exist_ok=True, parents=True)
    ds = dates()

    def read(d):
        f = cache / d
        if not f.exists():
            time.sleep(0.20)
            try:
                raw = get(SHFE.format(d))
                assert json.loads(raw)["o_curinstrument"]
                f.write_bytes(raw)
            except (
                subprocess.CalledProcessError,
                ValueError,
                KeyError,
                AssertionError,
            ):
                print("failed", d, flush=True)
                return d, {}
        rows = json.loads(f.read_bytes())["o_curinstrument"]
        a = {}
        for v in rows:
            name = v["PRODUCTID"].strip().split("_")[0].upper()
            m = str(v["DELIVERYMONTH"]).strip()
            if (
                name in PRODUCTS
                and len(m) == 4
                and m.isdigit()
                and m.endswith(("06", "12"))
            ):
                a[name + m] = [
                    v.get(k)
                    for k in [
                        "OPENPRICE",
                        "HIGHESTPRICE",
                        "LOWESTPRICE",
                        "CLOSEPRICE",
                        "VOLUME",
                        "PRESETTLEMENTPRICE",
                    ]
                ]
        return d, a

    with ThreadPoolExecutor(max_workers=3) as pool:
        result = {}
        for i, (d, a) in enumerate(pool.map(read, ds)):
            result[d] = a
            if i % 200 == 0:
                print(i, d, len(a), flush=True)
    save("daily.json.gz", result)
    print("missing", [d for d in result if not result[d]])


def bars(cache):
    cache.mkdir(exist_ok=True, parents=True)
    index = json.loads(
        get(f"https://api.github.com/repos/{REPO}/git/trees/{REV}?recursive=1")
    )
    assert not index["truncated"] and index["sha"] == REV
    files = {v["path"]: v for v in index["tree"]}
    ds = dates()
    targets = {}
    for prev, d in itertools.pairwise(ds):
        for product in PRODUCTS:
            c = product + month(d)
            nex = (date.fromisoformat(prev) + timedelta(1)).strftime("%Y%m%d")
            for day, hours in [
                (prev, range(21, 24)),
                (nex, range(3)),
                (d, range(9, 15)),
            ]:
                for h in hours:
                    targets.setdefault(c, {})[(day, h)] = d

    def one(c):
        path = f"5min/SHFE/{c[:2]}/{c}.csv"
        url = f"https://raw.githubusercontent.com/{REPO}/{REV}/{path}"
        f = cache / (c + ".csv")
        if not f.exists():
            f.write_bytes(get(url))
        raw = f.read_bytes()
        assert len(raw) == files[path]["size"]
        assert (
            hashlib.sha1(
                f"blob {len(raw)}\0".encode() + raw, usedforsecurity=False
            ).hexdigest()
            == files[path]["sha"]
        )
        lines = {}
        with f.open(encoding="utf-8-sig") as stream:
            reader = csv.reader(stream)
            assert next(reader) == [
                "datetime",
                "open",
                "high",
                "low",
                "close",
                "volume",
                "money",
                "open_interest",
            ]
            for t, o, h, l, b, v, _, _ in reader:
                d = targets[c].get((t[:10].replace("-", ""), int(t[11:13])))
                if d:
                    lines.setdefault(c + "-" + d, []).append([t[:16], o, h, l, b, v])
        print(c, len(lines), flush=True)
        return lines, {"url": url, "sha": files[path]["sha"], "size": len(raw)}

    data = {}
    sources = {}
    with ThreadPoolExecutor(max_workers=4) as pool:
        for c, (lines, src) in zip(
            sorted(targets), pool.map(one, sorted(targets)), strict=True
        ):
            data.update(lines)
            sources[c] = src
    save("bars.json.gz", data)
    (P / "sources.json").write_text(
        json.dumps({"daily": SHFE, "contracts": sources}, indent=2) + "\n"
    )


if __name__ == "__main__":
    (fetch if sys.argv[2] == "daily" else bars)(Path(sys.argv[1]))
