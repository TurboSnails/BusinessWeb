"""Download a fixed pre-signal sample of historical Northbound holdings."""

import concurrent.futures as cf
import gzip
import hashlib
import json
import os
import sys
import threading
import time
from pathlib import Path

import pandas as pd
import requests

HERE = Path(__file__).resolve().parent
OLD = HERE.parent / "short-term-north-stock-2026-12-26"
sys.path.insert(0, str(OLD))
from run238 import rank_only, source

CACHE = Path(os.getenv("L263_CACHE", "/tmp/L263/pages"))
URL = "https://datacenter-web.eastmoney.com/api/data/v1/get"
FIELDS = "SECURITY_CODE,TRADE_DATE,MUTUAL_TYPE,HOLD_SHARES,ADD_SHARES_REPAIR"
LOCAL = threading.local()


def digest(s):
    return hashlib.sha256(s.encode()).hexdigest()


def page(key, i):
    path = CACHE / f"{key}_{i}.json"
    if path.exists():
        return json.loads(path.read_text())
    if not hasattr(LOCAL, "session"):
        LOCAL.session = requests.Session()
        LOCAL.session.headers.update(
            {
                "Referer": "https://data.eastmoney.com/hsgtcg/",
                "User-Agent": "Mozilla/5.0",
            }
        )
    f = (
        "(TRADE_DATE='2017-06-30')"
        if key == "base"
        else f"""(SECURITY_CODE="{key}")(TRADE_DATE>='2017-06-01')(TRADE_DATE<='2023-08-25')"""
    )
    params = {
        "reportName": "RPT_MUTUAL_HOLDSTOCKNDATE_STA",
        "columns": FIELDS,
        "pageSize": 500,
        "pageNumber": i,
        "filter": f + '(INTERVAL_TYPE="1")',
        "source": "WEB",
        "client": "WEB",
        "sortColumns": "TRADE_DATE,SECURITY_CODE",
        "sortTypes": "1,1",
    }
    for attempt in range(5):
        time.sleep(0.65 + attempt * 3)
        try:
            r = LOCAL.session.get(URL, params=params, timeout=32)
            r.raise_for_status()
            obj = r.json()
            if not obj.get("result"):
                raise ValueError(str(obj)[:180])
            a = obj["result"]
            data = {
                "url": r.url,
                "sha256": hashlib.sha256(r.content).hexdigest(),
                "pages": a["pages"],
                "count": a["count"],
                "rows": [[row[c] for c in FIELDS.split(",")] for row in a["data"]],
            }
            path.write_text(json.dumps(data))
            return data
        except (ValueError, requests.RequestException) as e:
            print(key, i, str(e)[:220], flush=True)
            if attempt == 4:
                raise


def load(key):
    a = page(key, 1)
    pack = [a] + [page(key, i) for i in range(2, a["pages"] + 1)]
    rows = [r for p in pack for r in p["rows"]]
    assert len(rows) == a["count"] == len({(r[0], r[1]) for r in rows})
    if key == "base":
        assert all(r[1][:10] == "2017-06-30" for r in rows)
    else:
        assert all(
            r[0] == key and "2017-06-01" <= r[1][:10] <= "2023-08-25" for r in rows
        )
    print(key, len(rows), flush=True)
    return pack


def sample(rows):
    r = rank_only(source())
    freq = (
        r[r.day.between("2017-01-01", "2017-06-30")]
        .groupby(["venue", "code"])
        .size()
        .to_dict()
    )
    picks = []
    for venue in ["001", "003"]:
        names = [
            c
            for c, d, v, h, a in rows
            if v == venue and (h or 0) > 0 and c.startswith(("60", "00", "30"))
        ]
        top = sorted(names, key=lambda c: (-freq.get((venue, c), 0), c))[:12]
        others = sorted(set(names) - set(top), key=lambda c: digest("L263|" + c))[:48]
        for c in top + others:
            picks.append(
                [c, venue, "active" if c in top else "draw", freq.get((venue, c), 0)]
            )
    assert len({p[0] for p in picks}) == len(picks) == 120
    return pd.DataFrame(picks, columns=["code", "venue", "layer", "prior"])


def main():
    CACHE.mkdir(exist_ok=True, parents=True)
    pack = {"base": load("base")}
    z = sample([r for p in pack["base"] for r in p["rows"]])
    z.to_csv(HERE / "sample.csv", index=False)
    with cf.ThreadPoolExecutor(max_workers=4) as pool:
        jobs = {c: pool.submit(load, c) for c in z.code}
        for c, job in jobs.items():
            pack[c] = job.result()
    (HERE / "source.json.gz").write_bytes(
        gzip.compress(json.dumps(pack, separators=(",", ":")).encode(), mtime=0)
    )


if __name__ == "__main__":
    main()
