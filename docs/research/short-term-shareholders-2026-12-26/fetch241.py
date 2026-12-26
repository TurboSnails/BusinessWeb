"""Historical shareholder counts only. No quote or performance fields."""

import gzip
import hashlib
import json
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pandas as pd
import requests

HERE = Path(__file__).resolve().parent
CACHE = Path("/tmp/L241/counts")
URL = "https://datacenter-web.eastmoney.com/api/data/v1/get"
FIELDS = "SECURITY_CODE,END_DATE,HOLD_NOTICE_DATE,HOLDER_NUM,PRE_HOLDER_NUM,PRE_END_DATE,TOTAL_A_SHARES"
Q = {
    "reportName": "RPT_HOLDERNUM_DET",
    "columns": FIELDS,
    "filter": "(END_DATE>='2014-01-01')(END_DATE<='2023-08-11')(HOLD_NOTICE_DATE<='2023-08-11')",
    "source": "WEB",
    "client": "WEB",
    "pageSize": 500,
    "sortColumns": "END_DATE,SECURITY_CODE",
    "sortTypes": "1,1",
}


def page(i):
    p = CACHE / f"{i}.json"
    if not p.exists():
        for wait in [0.3, 2, 5, 10, 20]:
            time.sleep(wait)
            try:
                r = requests.get(URL, params={**Q, "pageNumber": i}, timeout=25)
                r.raise_for_status()
                result = r.json()["result"]
                assert result["data"]
                p.write_bytes(r.content)
                if i % 25 == 0:
                    print(i, flush=True)
                break
            except (
                ValueError,
                requests.RequestException,
                KeyError,
                TypeError,
                AssertionError,
            ) as ex:
                print(i, ex, flush=True)
    data = p.read_bytes()
    return json.loads(data)["result"], hashlib.sha256(data).hexdigest()


def fetch():
    CACHE.mkdir(exist_ok=True, parents=True)
    first = page(1)[0]
    print(first["pages"], first["count"], flush=True)
    with ThreadPoolExecutor(max_workers=4) as pool:
        blocks = list(pool.map(page, range(1, first["pages"] + 1)))
    assert all(
        r["count"] == first["count"] and r["pages"] == first["pages"] for r, h in blocks
    )
    rows = pd.DataFrame([d for r, h in blocks for d in r["data"]])
    assert set(rows) == set(FIELDS.split(",")) and len(rows) == first["count"]
    rows.columns = [c.lower() for c in rows.columns]
    for c in ["end_date", "hold_notice_date", "pre_end_date"]:
        rows[c] = pd.to_datetime(rows[c])
    assert max(rows.end_date.max(), rows.hold_notice_date.max()) <= pd.Timestamp(
        "2023-08-11"
    )
    assert pd.MultiIndex.from_frame(
        rows[["end_date", "security_code"]]
    ).is_monotonic_increasing
    print(rows.shape, rows.duplicated(["end_date", "security_code"]).sum())
    (HERE / "counts.csv.gz").write_bytes(
        gzip.compress(rows.to_csv(index=False).encode(), mtime=0)
    )
    (HERE / "source.json").write_text(
        json.dumps(
            {"url": URL, "query": Q, "n": len(rows), "pages": [h for r, h in blocks]},
            indent=2,
        )
        + "\n"
    )


if __name__ == "__main__":
    fetch()
