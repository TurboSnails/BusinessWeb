"""L-202. Capture Q1 ETF-only bars. Run in an environment with exchange_calendars 4.13.4."""

import gzip
import json
import subprocess
import time
from datetime import UTC, datetime
from pathlib import Path
from xml.etree.ElementTree import fromstring

HERE = Path(__file__).resolve().parent
PREV = HERE.parent / "short-term-cny-cross-2026-12-25/results.json"
CAL = HERE.parent / "calendar-cn-2026-11-30/inputs.json"
CACHE = Path("/tmp/seol202")
PAIRS = {"KR": ("069500", "277650"), "US": ("IVV", "IJH")}
TAPE = HERE / "prices.json.gz"


def read(p):
    return json.loads(
        gzip.decompress(p.read_bytes()) if p.suffix == ".gz" else p.read_bytes()
    )


def write(p, x):
    raw = (
        json.dumps(
            x,
            ensure_ascii=False,
            allow_nan=False,
            indent=None if p.suffix == ".gz" else 2,
        )
        + "\n"
    ).encode()
    p.write_bytes(gzip.compress(raw, mtime=0) if p.suffix == ".gz" else raw)


def get(url, path):
    f = CACHE / path
    if not f.exists():
        raw = subprocess.check_output(
            [
                "curl",
                "-fsSL",
                "--max-time",
                "20",
                "--retry",
                "2",
                "--compressed",
                "-A",
                "Mozilla/5.0",
                url,
            ]
        )
        f.write_bytes(raw)
        time.sleep(0.65)
    return f


def iso(t):
    return datetime.fromtimestamp(t, UTC).date().isoformat()


def feed(k, ds):
    ticker = k + ".KS" if k.isdigit() else k
    start = 1506816000 if k.isdigit() else 962409600
    url = f"https://query1.finance.yahoo.com/v8/finance/chart/{ticker}?period1={start}&period2=1780272000&interval=1d&events=div%2Csplits%2CcapitalGains"
    src = read(get(url, k + ".json"))["chart"]["result"][0]
    assert src["meta"]["symbol"] == ticker and not src["events"].get("capitalGains")
    q = src["indicators"]["quote"][0]
    quote = {
        iso(t): [q[f][i] for f in ("open", "high", "low", "close", "volume")]
        for i, t in enumerate(src["timestamp"])
        if iso(t) in ds
    }
    events = src["events"]
    div = {
        iso(x["date"]): x["amount"]
        for x in events["dividends"].values()
        if iso(x["date"])[5:7] <= "03"
    }
    splits = {
        iso(x["date"]): x["splitRatio"] for x in events.get("splits", {}).values()
    }
    assert set(div) <= set(ds)
    return {"yahoo": quote, "div": div, "splits": splits}


def naver(k, ds):
    path = get(
        f"https://fchart.stock.naver.com/sise.nhn?symbol={k}&timeframe=day&count=3000&requestType=0",
        k + ".xml",
    )
    data = fromstring(path.read_text(encoding="euc-kr")).find("chartdata")
    assert data.attrib["symbol"] == k
    days = {}
    pages = set()
    for i, row in enumerate(data.findall("item")[::-1]):
        s, *v = row.attrib["data"].split("|")
        d = f"{s[:4]}-{s[4:6]}-{s[6:]}"
        if d in ds:
            days[d] = int(v[-1])
            pages.add(i // 60 + 1)
    assert set(days) == set(ds)
    result = {}
    for n in sorted(pages):
        f = get(
            f"https://m.stock.naver.com/api/stock/{k}/price?pageSize=60&page={n}",
            f"{k}_{n}.json",
        )
        for r in read(f):
            d = r["localTradedAt"]
            if d in ds:
                assert d not in result
                result[d] = [
                    int(str(r[f]).replace(",", ""))
                    for f in (
                        "openPrice",
                        "highPrice",
                        "lowPrice",
                        "closePrice",
                        "accumulatedTradingVolume",
                    )
                ]
    assert set(result) == set(ds)
    return {"raw": result, "chart_volume": days}


def capture():
    import exchange_calendars as ec

    assert ec.__version__ == "4.13.4"
    CACHE.mkdir(exist_ok=True)
    out = {}
    for market, pair in PAIRS.items():
        exchange, start = ("XKRX", "2018") if market == "KR" else ("XNYS", "2001")
        ds = ec.get_calendar(
            exchange, start=start + "-01-01", end="2026-03-31"
        ).sessions
        days = list(ds[ds.month <= 3].strftime("%F"))
        out[market] = {"days": days}
        for k in pair:
            data = feed(k, days)
            if market == "KR":
                data.update(naver(k, days))
            else:
                assert len(data["yahoo"]) == len(days)
            out[market][k] = data
    write(TAPE, out)


if __name__ == "__main__":
    capture()
