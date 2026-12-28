"""Refresh the bounded historical snapshot. Offline replay needs only the saved extract."""

import gzip
import json
import sys
import time
from pathlib import Path

import pandas as pd
import requests

HERE = Path(__file__).resolve().parent
BASE = HERE.parents[2] / "research-py"
sys.path.insert(0, str(BASE))
from factorlab import store

URL = "https://datacenter-web.eastmoney.com/api/data/v1/get"
COLUMNS = "SECUCODE,SECURITY_CODE,SECURITY_NAME,APPLY_DATE,LISTING_DATE,MARKET_TYPE_NEW,BALLOT_PAY_DATE,ISSUE_PRICE,ONLINE_ISSUE_NUM,ONLINE_APPLY_UPPER,ONLINE_ISSUE_LWR,ONLINE_VA_SHARES,BALLOT_NUM,TOP_APPLY_MARKETCAP,MZYQ_PAY_FUND,OPEN_PRICE,CLOSE_PRICE,LD_OPEN_PREMIUM,LD_CLOSE_CHANGE"
START = "2019-07-22"
END = "2023-11-01"


def fetch():
    rows = []
    page = 1
    while True:
        q = {
            "reportName": "RPTA_APP_IPOAPPLY",
            "columns": COLUMNS,
            "sortColumns": "LISTING_DATE,SECURITY_CODE",
            "sortTypes": "1,1",
            "pageNumber": page,
            "pageSize": 500,
            "filter": f"(LISTING_DATE<'{END}')(LISTING_DATE>='{START}')",
            "source": "WEB",
            "client": "WEB",
        }
        r = requests.get(URL, params=q, timeout=30)
        r.raise_for_status()
        obj = r.json()
        assert obj["success"], obj["message"]
        data = obj["result"]
        rows.extend(data["data"])
        print(page, len(rows), flush=True)
        if page == data["pages"]:
            break
        page += 1
        time.sleep(1)
    assert len(rows) == data["count"]
    rows = [r for r in rows if r["MARKET_TYPE_NEW"] in ["科创板", "创业板注册制"]]
    assert len(rows) == len({r["SECURITY_CODE"] for r in rows})
    assert all(START <= r["LISTING_DATE"][:10] < END for r in rows)
    return rows


def local(rows):
    assert pd.Timestamp(END) <= store.lockbox_start("cn")
    table = pd.read_parquet(
        store.market_dir("cn") / "prices.parquet",
        columns=[
            "date",
            "code",
            "open",
            "close",
            "low",
            "volume",
            "is_suspended",
            "src",
        ],
        filters=[("date", ">=", pd.Timestamp(START)), ("date", "<", pd.Timestamp(END))],
    )
    assert table.date.max() < pd.Timestamp(END)
    print(table.code.iloc[0], table.src.value_counts())
    table["key"] = table.code.str.extract(r"(\d{6})")
    table = table.set_index(["key", "date"])
    assert table.index.is_unique
    for r in rows:
        key = (r["SECURITY_CODE"], pd.Timestamp(r["LISTING_DATE"]))
        r["local"] = (
            json.loads(table.loc[key].to_json()) if key in table.index else None
        )
    return rows


if __name__ == "__main__":
    dest = Path(sys.argv[1])
    if not dest.exists():
        dest.write_text(json.dumps(fetch()))
    out = local(json.loads(dest.read_text()))
    (HERE / "inputs.json.gz").write_bytes(
        gzip.compress(
            json.dumps(out, ensure_ascii=False, allow_nan=False).encode(), mtime=0
        )
    )
