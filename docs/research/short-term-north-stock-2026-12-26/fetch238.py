"""Archive pre-holdout Stock Connect turnover and historical buy/sell splits."""

import gzip
import hashlib
import json
import time
from pathlib import Path

import requests

HERE = Path(__file__).resolve().parent
CACHE = Path("/tmp/L238/cache")
URL = "https://datacenter-web.eastmoney.com/api/data/v1/get"
COLS = "TRADE_DATE,MUTUAL_TYPE,SECURITY_CODE,RANK,NET_BUY_AMT,BUY_AMT,SELL_AMT,DEAL_AMT"


def query(year, page):
    start = max("2014-11-17", f"{year}-01-01")
    end = min("2023-08-11", f"{year}-12-31")
    params = {
        "reportName": "RPT_MUTUAL_TOP10DEAL",
        "columns": COLS,
        "pageSize": 500,
        "pageNumber": page,
        "source": "WEB",
        "client": "WEB",
        "filter": f"""(MUTUAL_TYPE in ("001","003"))(TRADE_DATE>='{start}')(TRADE_DATE<='{end}')""",
        "sortColumns": "TRADE_DATE,MUTUAL_TYPE,RANK",
        "sortTypes": "1,1,1",
    }
    path = CACHE / f"{year}-{page}.json"
    req = requests.Request("GET", URL, params=params).prepare().url
    if not path.exists():
        for delay in [1.3, 4, 12, 40]:
            time.sleep(delay)
            try:
                r = requests.get(
                    req,
                    timeout=35,
                    headers={
                        "Referer": "https://data.eastmoney.com/hsgtV2/hsgtDetail/sdcjg.html",
                        "User-Agent": "Mozilla/5.0",
                    },
                )
                r.raise_for_status()
                assert r.json()["success"] and r.json()["result"]["data"]
            except (
                requests.RequestException,
                ValueError,
                TypeError,
                KeyError,
                AssertionError,
            ) as exc:
                print(year, page, type(exc).__name__, flush=True)
                if delay == 40:
                    raise
            else:
                path.write_bytes(r.content)
                break
    raw = path.read_bytes()
    result = json.loads(raw)["result"]
    assert all(
        start <= row["TRADE_DATE"][:10] <= end and row["MUTUAL_TYPE"] in ("001", "003")
        for row in result["data"]
    )
    return result, {
        "url": req,
        "sha256": hashlib.sha256(raw).hexdigest(),
        "count": len(result["data"]),
    }


def main():
    CACHE.mkdir(exist_ok=True, parents=True)
    archive = []
    for year in range(2014, 2024):
        rows = []
        proof = []
        page = 1
        while True:
            result, meta = query(year, page)
            rows.extend(result["data"])
            proof.append(meta)
            print(year, page, result["pages"], len(rows), result["count"], flush=True)
            if page == result["pages"]:
                break
            page += 1
        assert len(rows) == result["count"]
        archive.append({"year": year, "source": proof, "rows": rows})
    (HERE / "stockconnect.json.gz").write_bytes(
        gzip.compress(json.dumps(archive, separators=(",", ":")).encode(), mtime=0)
    )


if __name__ == "__main__":
    main()
