"""Issue and auction audit. Only publicly offered mainland convertible bonds."""

import gzip
import hashlib
import json
import time
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parent
URL = "https://datacenter-web.eastmoney.com/api/data/v1/get"
FIRST = "2022-08-01"
END = "2026-12-25"


def grab(url, cache, params=None):
    if not cache.exists():
        time.sleep(0.45)
        r = requests.get(url, params=params, timeout=18)
        r.raise_for_status()
        r.json()
        cache.write_bytes(r.content)
    return json.loads(cache.read_bytes()), hashlib.sha256(
        cache.read_bytes()
    ).hexdigest()


def issues(cache):
    params = {
        "reportName": "RPT_BOND_CB_LIST",
        "columns": "SECURITY_CODE,SECURITY_NAME_ABBR,LISTING_DATE,ISSUE_PRICE,ONLINE_GENERAL_AAU,ONLINE_GENERAL_LWR,PUBLIC_START_DATE,ISSUE_TYPE",
        "filter": f"(LISTING_DATE>='{FIRST}')(LISTING_DATE<='{END}')",
        "sortColumns": "SECURITY_CODE",
        "sortTypes": "1",
        "pageNumber": 1,
        "pageSize": 500,
    }
    result, h = grab(URL, cache / "issuance", params)
    rows = result["result"]["data"]
    assert len(rows) == result["result"]["count"]
    items = {
        v["SECURITY_CODE"]: {
            "day": v["LISTING_DATE"][:10],
            "name": v["SECURITY_NAME_ABBR"],
            "price": v["ISSUE_PRICE"],
            "rate": v["ONLINE_GENERAL_LWR"],
            "unit": v["ONLINE_GENERAL_AAU"],
            "sub": (v["PUBLIC_START_DATE"] or "")[:10],
            "kind": v["ISSUE_TYPE"],
        }
        for v in rows
        if not v["SECURITY_CODE"].startswith("404")
    }
    return {
        "sha256": h,
        "params": params,
        "issues": items,
        "successors": len(rows) - len(items),
    }


import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta


def fetch(k, item, cache):
    d = item["day"]
    last = str(date.fromisoformat(d) + timedelta(days=28))
    symbol = ("sh" if k.startswith("11") else "sz") + k
    url = f"https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param={symbol},day,{d},{last},40,"
    name = cache / (symbol + "qq")
    old = Path("/tmp/cb199") / ("qq" + symbol + ".json")
    if old.exists():
        q = json.loads(old.read_bytes())
        rows = q["data"].get(symbol, {}).get("day", [])
        if len(rows) >= 2 and rows[0][0] == d and not name.exists():
            name.write_bytes(old.read_bytes())
    result = {}
    try:
        qq, h = grab(url, name)
        result["qq"] = [
            h,
            [q[:6] for q in qq["data"][symbol].get("day", []) if d <= q[0] <= last][:3],
        ]
    except (requests.RequestException, KeyError, ValueError, TypeError) as e:
        print("qq", k, str(e)[:58], flush=True)
    for scale, first in [(60, "2022-08-01"), (5, "2026-07-27")]:
        if d < first:
            continue
        prefix = symbol + "_" + str(scale) + ".json"
        file = Path("/tmp/cb199/bars") / prefix
        if not file.exists():
            file = cache / prefix
        url = f"https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?symbol={symbol}&scale={scale}&ma=no&datalen=5001"
        try:
            a, h = grab(url, file)
            data = [
                [
                    r["day"][:16],
                    *[r[s] for s in ("open", "high", "low", "close", "volume")],
                ]
                for r in a
                if d <= r["day"][:10] <= last
            ]
            days = sorted({r[0][:10] for r in data})[:2]
            result[str(scale)] = [h, [r for r in data if r[0][:10] in days]]
        except (requests.RequestException, KeyError, ValueError, TypeError) as e:
            print(scale, k, str(e)[:48], flush=True)
    return result


def run(cache):
    cache.mkdir(parents=True, exist_ok=True)
    raw = issues(cache)
    jobs = raw["issues"]
    with ThreadPoolExecutor(2) as pool:
        pending = {k: pool.submit(fetch, k, item, cache) for k, item in jobs.items()}
        raw["checks"] = {k: v.result() for k, v in pending.items()}
    (ROOT / "checks.json.gz").write_bytes(
        gzip.compress(
            json.dumps(
                raw, ensure_ascii=False, sort_keys=True, separators=(",", ":")
            ).encode(),
            mtime=0,
        )
    )


if __name__ == "__main__":
    run(Path(sys.argv[1]))
