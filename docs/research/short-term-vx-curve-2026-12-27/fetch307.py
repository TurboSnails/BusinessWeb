"""Archive official monthly VX settlements, spot and split-adjusted ETF prices."""

import csv
import gzip
import hashlib
import json
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parent
CACHE = Path("/tmp/bw307")
CACHE.mkdir(exist_ok=True)
CAP = "2026-11-27"
CFE = "https://cdn.cboe.com/data/us/futures/market_statistics/historical_data/VX/VX_{}.csv"
NAV = "https://accounts.profunds.com/etfdata/ByFund/{}-historical_nav.csv"
YH = "https://query1.finance.yahoo.com/v8/finance/chart/{}?period1=1009843200&period2=1796083200&interval=1d&events=div%2Csplit%2CcapitalGains"
CAL = ROOT.parent / "short-term-bond-end-2026-12-25/data/calendar.json.gz"
DAYS = json.loads(gzip.decompress(CAL.read_bytes()))["days"]["XNYS"]


def save(f, obj):
    raw = json.dumps(
        obj, ensure_ascii=False, separators=(",", ":"), allow_nan=False
    ).encode()
    (ROOT / f).write_bytes(gzip.compress(raw, mtime=0))


def digest(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()


def get(url, name):
    p = CACHE / name
    if not p.exists():
        raw = subprocess.check_output(
            [
                "curl",
                "-A",
                "Mozilla/5.0",
                "--retry",
                "2",
                "--max-time",
                "35",
                "-fsSL",
                url,
            ]
        )
        p.write_bytes(raw)
        time.sleep(0.25)
    return p


def maturity(i):
    year, month = divmod(2014 * 12 + i + 1, 12)
    d = date(year, month + 1, 15)
    third = d + timedelta((4 - d.weekday()) % 7)
    return third - timedelta(days=30)


def contract(i):
    d = maturity(i)
    for j in (
        [1, 0]
        if str(d) in {"2024-06-19"}
        or str(d + timedelta(days=30)) <= CAP
        and str(d + timedelta(days=30)) not in DAYS
        else [0, 1]
    ):
        s = str(d - timedelta(j))
        try:
            p = get(CFE.format(s), s + ".csv")
        except subprocess.CalledProcessError:
            continue
        with p.open() as f:
            a = list(csv.DictReader(f))
        assert all(
            "(" in r["Futures"] and d.strftime("(%b %Y)") in r["Futures"] for r in a
        ), s
        if s <= CAP:
            assert a[-1]["Trade Date"] == s, s
        return s, {
            "sha": digest(p),
            "settle": {
                r["Trade Date"]: float(r["Settle"])
                for r in a
                if r["Trade Date"] <= CAP and float(r["Settle"]) > 0
            },
        }
    print("missing", i, d)
    return str(d), None


def etf(k):
    p = get(YH.format(k), k + ".json")
    f = get(NAV.format(k), k + ".csv")
    d = json.loads(p.read_bytes())["chart"]["result"][0]
    assert set(d["events"]) == {"splits"} and d["meta"]["currency"] == "USD"
    tz = ZoneInfo("America/New_York")

    def day(t):
        return str(datetime.fromtimestamp(t, tz).date())

    q = d["indicators"]["quote"][0]
    rows = {
        day(t): [q[x][i] for x in ("open", "high", "low", "close", "volume")]
        for i, t in enumerate(d["timestamp"])
        if "2014" <= day(t) <= CAP
    }
    with f.open() as raw:
        nav = {
            str(datetime.strptime(v["Date"], "%m/%d/%Y").date()): [
                float(v["NAV"]),
                float(v["Prior NAV"]),
            ]
            for v in csv.DictReader(raw)
        }
    keep = [s for s in DAYS if "2014" <= s <= CAP]
    print(
        k,
        len(keep),
        len(rows),
        len(set(keep) - nav.keys()),
        set(keep) - rows.keys(),
        rows.keys() - set(keep),
    )
    return {
        "quote_sha": digest(p),
        "nav_sha": digest(f),
        "splits": {
            day(v["date"]): v["splitRatio"]
            for v in d["events"]["splits"].values()
            if "2014" <= day(v["date"]) <= CAP
        },
        "ohlcv": rows,
        "nav": {s: nav[s] for s in keep if s in nav},
    }


if __name__ == "__main__":
    funds = {k: etf(k) for k in ("SVXY", "VIXY")}
    save("funds.json.gz", funds)
    with ThreadPoolExecutor(4) as ex:
        vx = dict(ex.map(contract, range(157)))
    assert all(vx.values())
    save("vx.json.gz", vx)
    spot = dict(
        json.loads((ROOT.parents[2] / "data-raw/market-radar/VIX.json").read_bytes())
    )
    save("spot.json.gz", {s: spot[s] for s in DAYS if "2014" <= s <= CAP})
