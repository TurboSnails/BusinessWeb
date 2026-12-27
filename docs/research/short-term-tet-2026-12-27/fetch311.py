"""Freeze only Vietnamese indices and ETFs in Jan–May. UTC+7 sessions."""

import gzip
import json
from datetime import datetime, timedelta, timezone
from hashlib import sha256
from pathlib import Path

import requests

HERE = Path(__file__).resolve().parent
CACHE = Path("/tmp/bw311")
TAPE = HERE / "bars.json.gz"
PAIRS = {"index": ("VN30", "VNMIDCAP"), "fund": ("E1VFVN30", "FUEDCMID")}
ZONE = timezone(timedelta(hours=7))


def fetch(code, api):
    sym = "VNMID" if code == "VNMIDCAP" and api == "vp" else code
    path = CACHE / (sym + "_" + api)
    if not path.exists():
        h = {"User-Agent": "Mozilla/5.0"}
        if api == "vc":
            r = requests.post(
                "https://trading.vietcap.com.vn/api/chart/OHLCChart/gap-chart",
                json={
                    "timeFrame": "ONE_DAY",
                    "symbols": [sym],
                    "countBack": 4000,
                    "to": 1780272000,
                },
                headers=h,
                timeout=30,
            )
        else:
            url = (
                f"https://histdatafeed.vps.com.vn/tradingview/history?symbol={sym}&resolution=D&from=1388534400&to=1780272000"
                if api == "vp"
                else f"https://services.entrade.com.vn/chart-api/v2/ohlcs/stock?from=1388534400&to=1780272000&symbol={sym}&resolution=1D"
            )
            r = requests.get(url, headers=h, timeout=30)
        r.raise_for_status()
        path.write_bytes(r.content)
    raw = path.read_bytes()
    z = json.loads(raw)
    if api == "vc":
        z = z[0]
    assert z.get("symbol", sym) == sym
    bars = {}
    fund = code in PAIRS["fund"]
    mult = 1000 if fund and api != "vc" else 1
    for t, o, h, l, c, v in zip(*(z[k] for k in "tohlcv"), strict=True):
        d = datetime.fromtimestamp(int(t), ZONE).date()
        if not (
            (2023 if fund else 2016) <= d.year <= 2026
            and (d.month <= 4 or (d.month == 5 and d.day <= 12))
        ):
            continue
        assert d.isoformat() not in bars
        bars[d.isoformat()] = [round(float(x) * mult, 6) for x in [o, h, l, c]] + [
            int(v)
        ]
    return {"hash": sha256(raw).hexdigest(), "symbol": sym, "scale": mult, "bars": bars}


if __name__ == "__main__":
    CACHE.mkdir(exist_ok=True)
    all_codes = ["VNINDEX", *PAIRS["index"], *PAIRS["fund"]]
    z = {
        api: {k: fetch(k, api) for k in (all_codes if api != "dn" else PAIRS["fund"])}
        for api in ["vc", "vp", "dn"]
    }
    TAPE.write_bytes(
        gzip.compress(
            json.dumps(z, separators=(",", ":"), allow_nan=False).encode(), mtime=0
        )
    )
    for api, series in z.items():
        print(api, {k: len(v["bars"]) for k, v in series.items()})
    cal = lambda api: {d for d, r in z[api]["VNINDEX"]["bars"].items() if r[-1] > 0}
    print(cal("vc") ^ cal("vp"))
