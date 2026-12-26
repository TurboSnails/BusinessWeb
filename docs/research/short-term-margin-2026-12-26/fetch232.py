"""End-of-month official margin files, through August 2023. Store numeric facts only."""

import gzip
import hashlib
import json
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
from pathlib import Path

import pandas as pd
import requests

HERE = Path(__file__).resolve().parent
SRC = HERE.parent / "short-term-rebalance-2026-12-26"
sys.path.insert(0, str(SRC))
# isort: split
import rebalance221  # noqa: F401
from scan import CUT, store

CACHE = Path("/tmp/L232/cache")
SSE = "https://query.sse.com.cn/marketdata/tradedata/queryMargin.do"
SZSE = "https://www.szse.cn/api/report/ShowReport"


def schedule():
    assert CUT <= pd.Timestamp("2023-11-01")
    frame = pd.read_parquet(
        store.market_dir("cn") / "prices.parquet",
        columns=["date"],
        filters=[
            ("date", ">=", pd.Timestamp("2012-12-01")),
            ("date", "<", pd.Timestamp("2023-09-01")),
        ],
    )
    days = frame.date.drop_duplicates().sort_values()
    return days.groupby(days.dt.to_period("M")).max().dt.strftime("%Y-%m-%d").tolist()


def parse(venue, d, blob):
    if venue == "sh":
        obj = json.loads(blob)
        data = obj["result"]
        assert data and all(t["opDate"] == d.replace("-", "") for t in data)
        assert len(data) < 5000 and int(obj["pageHelp"]["total"]) == len(data)
        rows = [
            (t["stockCode"], t["rzye"], t["rzmre"], t["rqyl"], t["rqmcl"], t["rzche"])
            for t in data
        ]
    else:
        table = pd.read_excel(BytesIO(blob), engine="openpyxl", dtype=str)
        table.columns = [str(c).split("(")[0].strip() for c in table.columns]
        cols = ["证券代码", "融资余额", "融资买入额", "融券余量", "融券卖出量"]
        assert not table.empty and set(cols) <= set(table)
        rows = list(table[cols].itertuples(index=False, name=None))
    result = {}
    for code, *values in rows:
        name = str(code).strip().zfill(6)
        if not name.startswith(("60", "68") if venue == "sh" else ("00", "30")):
            continue
        assert name.isdigit() and len(name) == 6 and name not in result
        result[name] = [int(str(v).replace(",", "")) for v in values]
        if venue == "sz":
            result[name].append("")
    assert len(result) > 30
    return result


def load(job):
    venue, d = job
    path = CACHE / (venue + d)
    if venue == "sh":
        url = SSE
        params = {
            "isPagination": "true",
            "tabType": "mxtype",
            "detailsDate": d.replace("-", ""),
            "stockCode": "",
            "beginDate": "",
            "endDate": "",
            "pageHelp.pageSize": 5000,
            "pageHelp.pageCount": 50,
            "pageHelp.pageNo": 1,
            "pageHelp.beginPage": 1,
            "pageHelp.cacheSize": 1,
            "pageHelp.endPage": 21,
        }
        ref = "https://www.sse.com.cn/"
    else:
        url = SZSE
        params = {
            "SHOWTYPE": "xlsx",
            "CATALOGID": "1837_xxpl",
            "txtDate": d,
            "tab2PAGENO": 1,
            "TABKEY": "tab2",
        }
        ref = "https://www.szse.cn/disclosure/margin/margin/index.html"
    req = requests.Request("GET", url, params=params).prepare().url
    for delay in (0.3, 1.5, 5):
        try:
            if path.exists():
                blob = path.read_bytes()
            else:
                time.sleep(delay)
                r = requests.get(
                    req,
                    headers={"Referer": ref, "User-Agent": "Mozilla/5.0"},
                    timeout=20,
                )
                r.raise_for_status()
                blob = r.content
            rows = parse(venue, d, blob)
            if not path.exists():
                path.write_bytes(blob)
            return {
                "day": d,
                "venue": venue,
                "url": req,
                "sha256": hashlib.sha256(blob).hexdigest(),
                "rows": rows,
            }
        except Exception as error:
            print(venue, d, repr(error)[:160], flush=True)
            if path.exists():
                raise
    return {"day": d, "venue": venue, "url": req, "rows": {}}


def main():
    CACHE.mkdir(parents=True, exist_ok=True)
    dates = schedule()
    assert len(dates) == 129
    with ThreadPoolExecutor(6) as pool:
        data = list(pool.map(load, [(k, d) for d in dates for k in ("sh", "sz")]))
    out = ["date,code,balance,buy,short_balance,short_sell,repay"]
    for f in data:
        rows = f.pop("rows")
        f["count"] = len(rows)
        out.extend(
            ",".join([f["day"], k, *map(str, v)]) for k, v in sorted(rows.items())
        )
    (HERE / "inputs.csv.gz").write_bytes(
        gzip.compress(("\n".join(out) + "\n").encode(), mtime=0)
    )
    (HERE / "sources.json").write_text(json.dumps(data, indent=2) + "\n")
    print(len(out) - 1, [(f["venue"], f["day"]) for f in data if not f["count"]])


if __name__ == "__main__":
    main()
