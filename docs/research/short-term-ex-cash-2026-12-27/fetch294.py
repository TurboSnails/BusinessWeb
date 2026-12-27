"""Snapshot cash and stock distributions only, excluding all provider return fields."""

import hashlib
import json
import time
from pathlib import Path

import pandas as pd
import requests

HERE = Path(__file__).resolve().parent
URL = "https://datacenter-web.eastmoney.com/api/data/v1/get"
FIELDS = "SECURITY_CODE,REPORT_DATE,PRETAX_BONUS_RMB,BONUS_IT_RATIO,BONUS_RATIO,IT_RATIO,EQUITY_RECORD_DATE,EX_DIVIDEND_DATE"
PARAMS = {
    "reportName": "RPT_SHAREBONUS_DET",
    "columns": FIELDS,
    "pageSize": 500,
    "filter": "(EX_DIVIDEND_DATE>='2015-09-09')(EX_DIVIDEND_DATE<='2023-08-15')",
    "source": "WEB",
    "client": "WEB",
    "sortColumns": "EX_DIVIDEND_DATE,SECURITY_CODE,REPORT_DATE",
    "sortTypes": "1,1,1",
}


def main():
    rows = []
    s = requests.Session()
    for i in range(1, 100):
        for attempt in range(4):
            try:
                resp = s.get(URL, params={**PARAMS, "pageNumber": i}, timeout=15)
                resp.raise_for_status()
                out = resp.json()
                page = out["result"]
                if not page:
                    raise ValueError(str(out)[:200])
                break
            except (ValueError, requests.RequestException, KeyError):
                if attempt == 3:
                    raise
                time.sleep(2**attempt)
        if i == 1:
            count = page["count"]
            version = []
        assert count == page["count"]
        version.append(out["version"])
        rows.extend(page["data"])
        print(i, page["pages"], len(rows), flush=True)
        if i == page["pages"]:
            break
        time.sleep(0.3)
    assert len(rows) == count
    df = pd.DataFrame(rows)[FIELDS.split(",")]
    for c in df.columns:
        if c.endswith("_DATE"):
            df[c] = df[c].str[:10]
    assert not df.duplicated().any()
    df.columns = [
        "code",
        "period",
        "cash10",
        "split",
        "bonus",
        "transfer",
        "record",
        "ex",
    ]
    assert df.equals(df.sort_values(["ex", "code", "period"]))
    file = HERE / "events.csv.gz"
    df.to_csv(file, index=False, compression={"method": "gzip", "mtime": 0})
    meta = {
        "source": URL,
        "params": PARAMS,
        "count": count,
        "version": version,
        "sha256": hashlib.sha256(file.read_bytes()).hexdigest(),
    }
    (HERE / "source.json").write_text(json.dumps(meta, indent=2) + "\n")


if __name__ == "__main__":
    main()
