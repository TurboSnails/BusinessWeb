"""Refresh only on purpose. Trading and audit read the same frozen data offline."""

import gzip
import hashlib
import html
import json
import sys
from datetime import UTC, datetime
from pathlib import Path
from urllib.request import Request, urlopen

HERE = Path(__file__).resolve().parent
CAL = HERE.parent / "short-term-bond-end-2026-12-25/data/calendar.json.gz"
SYMS = ["OEF", "SPY", "QQQ", "IWM"]
PAGES = {"OEF": "239723/OEF", "IWM": "239710/IWM"}


def date(t):
    return datetime.fromtimestamp(t, UTC).date().isoformat()


def clean(d):
    return datetime.strptime(str(d), "%Y%m%d").date().isoformat()


def capture(folder=None):
    sources = {}
    days = json.loads(gzip.decompress(CAL.read_bytes()))["days"]["XNYS"]

    def fetch(name, url):
        data = (
            (Path(folder) / name).read_bytes()
            if folder
            else urlopen(
                Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=45
            ).read()
        )
        sources[name] = {"url": url, "sha256": hashlib.sha256(data).hexdigest()}
        return data

    data = {}
    for s in SYMS:
        start = 946684800 if s == "OEF" else 725846400
        url = f"https://query1.finance.yahoo.com/v8/finance/chart/{s}?period1={start}&period2=1796083200&interval=1d&events=div%2Csplits"
        d = json.loads(fetch(s + ".json", url))["chart"]["result"][0]
        assert d["meta"]["symbol"] == s and d["meta"]["currency"] == "USD"
        raw = list(map(date, d["timestamp"]))
        assert len(set(raw)) == len(raw)
        q = d["indicators"]["quote"][0]
        quotes = zip(
            *(q[z] for z in ["open", "close", "high", "low", "volume"]),
            d["indicators"]["adjclose"][0]["adjclose"],
            strict=True,
        )
        a = dict(zip(raw, quotes, strict=True))
        assert set(days) == {t for t in raw if days[0] <= t <= days[-1]}
        events = d["events"]
        dy = {
            date(v["date"]): v["amount"]
            for v in events["dividends"].values()
            if date(v["date"]) in days
        }
        splits = {
            date(v["date"]): v["numerator"] / v["denominator"]
            for v in events.get("splits", {}).values()
            if date(v["date"]) in days
        }
        cash = dy
        if s in PAGES:
            text = html.unescape(
                fetch(
                    s.lower() + ".html",
                    "https://www.ishares.com/us/products/" + PAGES[s],
                ).decode()
            )
            i = text.index('"exDate":{')
            obj = json.JSONDecoder().raw_decode(text[text.rindex("{", 0, i) :])[0]
            dates = [clean(v) for v in obj["exDate"]["value"]]
            assert len(dates) == len(set(dates))
            cash = {
                d: float(v)
                for d, v in zip(dates, obj["totalDistribution"]["value"], strict=True)
                if days[0] <= d <= days[-1]
            }
            assert set(cash) <= set(days)
        data[s] = {
            "rows": [a[t] for t in days],
            "div": cash,
            "yahoo": dy,
            "splits": splits,
        }
    (HERE / "funds.json.gz").write_bytes(
        gzip.compress(
            json.dumps(data, separators=(",", ":"), allow_nan=False).encode(), mtime=0
        )
    )
    (HERE / "sources.json").write_text(json.dumps(sources, indent=2) + "\n")


if __name__ == "__main__":
    capture(*sys.argv[1:])
