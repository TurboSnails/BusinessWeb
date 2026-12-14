"""Yahoo Finance valuation collector for the owner's holdings (/invest/my-plan).

Called as: uv run --python 3.12 --with yfinance==1.8.0 python scripts/owner-valuation-yf.py
Reads {"symbols":[...]} from stdin and writes raw facts as JSON to stdout:
price, trailing / forward EPS and P/E, next earnings date (start of Yahoo's window) and whether Yahoo marks it as an estimate.
Each ticker is isolated and throttled; this script must not be called from local acceptance runs.
"""
import datetime as dt
import json
import math
import sys
import time

import yfinance as yf

THROTTLE = 0.35


def number(value):
    try:
        out = float(value)
        return out if math.isfinite(out) else None
    except (TypeError, ValueError):
        return None


def day(ts):
    ts = number(ts)
    if ts is None:
        return None
    return dt.datetime.fromtimestamp(ts, dt.timezone.utc).date().isoformat()


def main():
    request = json.load(sys.stdin)
    result = {}
    for i, symbol in enumerate(request.get("symbols", [])):
        if i:
            time.sleep(THROTTLE)
        try:
            info = yf.Ticker(symbol).info or {}
            result[symbol] = {
                "price": number(info.get("regularMarketPrice")) or number(info.get("currentPrice")),
                "trailingEps": number(info.get("trailingEps")),
                "forwardEps": number(info.get("forwardEps")),
                "trailingPE": number(info.get("trailingPE")),
                "forwardPE": number(info.get("forwardPE")),
                "earningsStart": day(info.get("earningsTimestampStart")),
                "earningsEstimate": bool(info.get("isEarningsDateEstimate")),
                "error": None,
            }
        except Exception as exc:  # one failed ticker must not discard others
            result[symbol] = {"error": f"{type(exc).__name__}: {exc}"[:200]}
    json.dump(result, sys.stdout, separators=(",", ":"))


if __name__ == "__main__":
    main()
