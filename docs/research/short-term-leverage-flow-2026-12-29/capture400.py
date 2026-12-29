"""Refresh only when intentionally changing the frozen ProShares vintage."""
import csv
import gzip
import io
import json
from datetime import datetime
from hashlib import sha256
from pathlib import Path
from urllib.request import Request, urlopen

HERE = Path(__file__).resolve().parent
CAL = HERE.parent / "short-term-bond-end-2026-12-25/data/calendar.json.gz"
PRICES = HERE.parent / "short-term-option-week-2026-12-28/funds.json.gz"
AUM = HERE / "aum.json.gz"
PAIRS = {"QQQ": ("TQQQ", "SQQQ"), "SPY": ("UPRO", "SPXU")}


def read(path):
    return json.loads(gzip.decompress(path.read_bytes()))


def capture(symbol, days):
    url = f"https://accounts.profunds.com/etfdata/ByFund/{symbol}-historical_nav.csv"
    raw = urlopen(Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=30).read()
    assets = {}
    for r in csv.DictReader(io.StringIO(raw.decode("utf-8-sig"))):
        d = datetime.strptime(r["Date"], "%m/%d/%Y").date().isoformat()
        if days[0] <= d <= days[-1]:
            assert d not in assets and r["Ticker"] == symbol
            assets[d] = float(r["Assets Under Management"])
    assert set(days) <= assets.keys() and min(assets.values()) > 0
    return dict(url=url, sourceSha256=sha256(raw).hexdigest(), usd=[assets[d] for d in days])


if __name__ == "__main__":
    days = [d for d in read(CAL)["days"]["XNYS"] if "2010-03" <= d < "2026-11"]
    data = {s: capture(s, days) for pair in PAIRS.values() for s in pair}
    payload = json.dumps(dict(days=days, funds=data), separators=(",", ":"), allow_nan=False)
    AUM.write_bytes(gzip.compress(payload.encode(), mtime=0))
