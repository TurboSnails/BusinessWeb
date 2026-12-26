"""Collect public, date-limited bond observations for the L-230 replay."""

import gzip
import json
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import requests

HERE = Path(__file__).resolve().parent
CACHE = Path("/tmp/L230/cache")
CUT = "2026-12-25"
EM = "https://datacenter-web.eastmoney.com/api/data"
MINUTE = "https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData"


def cache(name, getter):
    p = CACHE / (name + ".json")
    if not p.exists():
        for delay in (0.4, 2, 6):
            time.sleep(delay)
            try:
                data = getter()
                if not data:
                    raise ValueError("empty")
                p.write_text(json.dumps(data, allow_nan=False))
                break
            except (
                ValueError,
                KeyError,
                IndexError,
                TypeError,
                requests.RequestException,
            ) as err:
                print(name, err, flush=True)
    return json.loads(p.read_text())


def get(url, **kwargs):
    r = requests.get(url, params=kwargs, timeout=25)
    r.raise_for_status()
    return r.json()


def rows():
    data = get(
        EM + "/v1/get",
        reportName="RPT_BOND_CB_LIST",
        columns="SECURITY_CODE,SECURITY_NAME_ABBR,LISTING_DATE,ACTUAL_ISSUE_SCALE,VALUE_DATE,NOTICE_DATE_SH",
        sortColumns="LISTING_DATE",
        sortTypes="-1",
        pageSize=300,
        pageNumber=1,
        source="WEB",
        client="WEB",
    )["result"]["data"]
    assert data[-1]["LISTING_DATE"] < "2026-01"
    return {
        r["SECURITY_CODE"]: {
            "listed": r["LISTING_DATE"][:10],
            "name": r["SECURITY_NAME_ABBR"],
            "size": r["ACTUAL_ISSUE_SCALE"],
            "issue": r["VALUE_DATE"][:10],
            "notice": (r["NOTICE_DATE_SH"] or "")[:10] or None,
        }
        for r in data
        if r["LISTING_DATE"]
        and "2026-01-01" <= r["LISTING_DATE"][:10] <= CUT
        and not r["SECURITY_CODE"].startswith("404")
    }


def daily(k):
    import akshare as ak

    symbol = ("sh" if k.startswith(("11", "51")) else "sz") + k
    fn = ak.fund_etf_hist_sina if k.startswith("51") else ak.bond_cb_daily_sina
    return [
        [str(t.date)[:10], float(t.open), float(t.close), float(t.volume)]
        for t in fn(symbol=symbol).itertuples()
        if "2026-05-01" <= str(t.date)[:10] <= CUT
    ]


def levels(k):
    raw = get(
        EM + "/get",
        sty="ALL",
        st="date",
        sr="1",
        source="WEB",
        type="RPTA_WEB_KZZ_LS",
        filter=f'(zcode="{k}")',
        p=1,
        ps=8000,
    )["result"]["data"]
    return [
        [t["DATE"][:10], t["FCLOSE"], t["SWAPOR"], t["SWAPVALUE"]]
        for t in raw
        if "2026-10-01" <= t["DATE"][:10] <= CUT
    ]


def minutes(k):
    raw = get(
        MINUTE,
        symbol=("sh" if k.startswith("11") else "sz") + k,
        scale=5,
        ma="no",
        datalen=5001,
    )
    return [
        [
            r["day"][:16],
            *[float(r[j]) for j in ("open", "high", "low", "close", "volume")],
        ]
        for r in raw
        if "2026-10-01" <= r["day"][:10] <= CUT
    ]


def collect(k):
    out = {"days": cache("day" + k, lambda: daily(k))}
    if not k.startswith("51"):
        out["em"] = cache("em" + k, lambda: levels(k))
        if INFO[k]["listed"] >= "2026-10":
            out["bars"] = cache("min" + k, lambda: minutes(k))
    print(k, len(out["days"]), flush=True)
    return out


if __name__ == "__main__":
    CACHE.mkdir(parents=True, exist_ok=True)
    INFO = cache("issues", rows)
    keys = [
        "511380",
        "510300",
        *sorted(k for k, x in INFO.items() if x["issue"] >= "2026-01-01"),
    ]
    cache("day511380", lambda: daily("511380"))
    with ThreadPoolExecutor(3) as pool:
        data = dict(zip(keys, pool.map(collect, keys), strict=True))
    (HERE / "inputs.json.gz").write_bytes(
        gzip.compress(
            json.dumps(
                {"issues": INFO, "prices": data},
                ensure_ascii=False,
                allow_nan=False,
                sort_keys=True,
            ).encode(),
            mtime=0,
        )
    )
