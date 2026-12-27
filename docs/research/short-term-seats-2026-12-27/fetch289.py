"""Stable paging. Annual non-overlapping ranges with explicit historical bounds."""

import gzip
import json
import os
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path
from threading import local

import requests

ROOT = Path(__file__).resolve().parent
FIRST = date(2010, 1, 4)
END = date(2023, 8, 15)
ENDPOINT = "https://datacenter-web.eastmoney.com/api/data/v1/get"
COMMON = "SECURITY_CODE,TRADE_DATE,EXPLANATION,CLOSE_PRICE,ACCUM_AMOUNT,"
SOURCES = {
    "org": ("RPT_ORGANIZATION_TRADE_DETAILS", "BUY_AMT,SELL_AMT,NET_BUY_AMT"),
    "all": (
        "RPT_DAILYBILLBOARD_DETAILSNEW",
        "BILLBOARD_BUY_AMT,BILLBOARD_SELL_AMT,BILLBOARD_NET_AMT",
    ),
}
CACHE = Path(os.environ.get("CACHE289", "/tmp/bw289/pages"))


SESSIONS = local()


def get(k, a, b, page):
    assert FIRST <= a <= b <= END
    cache = CACHE / f"{k}_{a}_{b}_{page}.json"
    if cache.exists():
        return json.loads(cache.read_text())
    if not hasattr(SESSIONS, "http"):
        SESSIONS.http = requests.Session()
    report, fields = SOURCES[k]
    cols = (COMMON + fields).split(",")
    params = {
        "sortColumns": "TRADE_DATE,SECURITY_CODE,EXPLANATION",
        "sortTypes": "1,1,1",
        "reportName": report,
        "pageNumber": page,
        "pageSize": 500,
        "columns": ",".join(cols),
        "source": "WEB",
        "client": "WEB",
        "filter": f"(TRADE_DATE>='{a}')(TRADE_DATE<='{b}')",
    }
    for i in range(5):
        try:
            time.sleep(0.3)
            req = SESSIONS.http.get(ENDPOINT, params=params, timeout=30)
            req.raise_for_status()
            z = req.json()
            if not z.get("result"):
                raise ValueError(str(z)[:175])
            v = z["result"]
            break
        except (ValueError, requests.RequestException):
            if i == 4:
                raise
            time.sleep(2**i)
    n = v["count"]
    rows = []
    if page <= v["pages"]:
        assert len(v["data"]) == min(500, n - 500 * (page - 1))
        for r in v["data"]:
            row = [r[c] for c in cols]
            row[1] = row[1][:10]
            assert str(a) <= row[1] <= str(b)
            rows.append(row)
    data = {
        "kind": k,
        "a": str(a),
        "b": str(b),
        "page": page,
        "pages": v["pages"],
        "count": n,
        "rows": rows,
    }
    CACHE.mkdir(exist_ok=True, parents=True)
    cache.write_text(json.dumps(data, ensure_ascii=False))
    return data


def batch(arg):
    k, y = arg
    a = max(FIRST, date(y, 1, 1))
    b = min(END, date(y, 12, 31))
    first = get(k, a, b, 1)
    out = [first] + [get(k, a, b, n) for n in range(2, first["pages"] + 1)]
    assert all(
        (g["count"], g["pages"]) == (first["count"], first["pages"]) for g in out
    )
    assert sum(len(g["rows"]) for g in out) == first["count"]
    print(k, y, len(out), first["count"], flush=True)
    return out


def main():
    jobs = [(k, y) for y in range(2023, 2009, -1) for k in SOURCES]
    with ThreadPoolExecutor(6) as pool:
        groups = list(pool.map(batch, jobs))
    raw = sorted(
        (r for group in groups for r in group),
        key=lambda r: (r["kind"], r["a"], r["page"]),
    )
    (ROOT / "lists.json.gz").write_bytes(
        gzip.compress(
            json.dumps(raw, ensure_ascii=False, separators=(",", ":")).encode(), mtime=0
        )
    )


if __name__ == "__main__":
    main()
