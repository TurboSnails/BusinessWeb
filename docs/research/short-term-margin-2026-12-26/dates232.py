"""Verify Shenzhen download date, unfiltered row count and visible first page."""

import hashlib
import json
import time
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO

import pandas as pd
import requests

from fetch232 import CACHE, HERE, SZSE, schedule


def verify(day):
    path = CACHE / ("check-" + day)
    req = (
        requests.Request(
            "GET",
            SZSE + "/data",
            params={
                "SHOWTYPE": "JSON",
                "CATALOGID": "1837_xxpl",
                "txtDate": day,
                "TABKEY": "tab2",
            },
        )
        .prepare()
        .url
    )
    if not path.exists():
        for delay in (0.6, 2, 5):
            time.sleep(delay)
            try:
                r = requests.get(
                    req,
                    headers={
                        "Referer": "https://www.szse.cn/disclosure/margin/margin/index.html"
                    },
                    timeout=20,
                )
                r.raise_for_status()
                assert r.json()[0]["metadata"]["subname"] == day
                path.write_bytes(r.content)
                break
            except requests.RequestException:
                continue
    blob = path.read_bytes()
    f = json.loads(blob)[0]
    a = pd.read_excel(
        BytesIO((CACHE / ("sz" + day)).read_bytes()), engine="openpyxl", dtype=str
    )
    a.columns = [str(c).split("(")[0].strip() for c in a.columns]
    assert f["metadata"]["subname"] == day and f["metadata"]["recordcount"] == len(a)
    assert f["data"]
    for i, t in enumerate(f["data"]):
        assert a["证券代码"][i] == t["zqdm"]
        for col, k, unit in [
            ("融资余额", "jrrzye", 1e8),
            ("融资买入额", "jrrzmr", 1e8),
            ("融券余量", "jrrjyl", 1e4),
            ("融券卖出量", "jrrjmc", 1e4),
        ]:
            assert (
                abs(
                    float(a[col][i].replace(",", ""))
                    - float(t[k].replace(",", "")) * unit
                )
                <= unit * 0.01 + 1
            ), (day, i, col, t, a.iloc[i])
    return {
        "day": day,
        "url": req,
        "sha256": hashlib.sha256(blob).hexdigest(),
        "count": len(a),
        "checked": len(f["data"]),
    }


def close_check(day):
    a = pd.read_excel(
        BytesIO((CACHE / ("sz" + day)).read_bytes()), engine="openpyxl", dtype=str
    )
    a.columns = [str(c).split("(")[0].strip() for c in a.columns]
    a = a[a["证券代码"].str.startswith(("00", "30"))]
    return pd.DataFrame(
        {
            "date": day,
            "code": a["证券代码"],
            "shares": a["融券余量"].str.replace(",", "").astype(int),
            "amount": a["融券余额"].str.replace(",", "").astype(int),
        }
    )


def main():
    from fetch232 import CUT, store

    days = schedule()
    raw = pd.read_parquet(
        store.market_dir("cn") / "prices.parquet",
        columns=["date", "code", "close"],
        filters=[
            ("date", ">=", pd.Timestamp(days[0])),
            ("date", "<", min(CUT, pd.Timestamp("2023-09-01"))),
        ],
    )
    dates = pd.DatetimeIndex(pd.to_datetime(days))
    ref = raw[raw.date.isin(dates)].copy()
    ref["date"] = ref.date.dt.strftime("%F")
    with ThreadPoolExecutor(3) as p:
        f = pd.concat(list(p.map(close_check, days))).merge(
            ref, on=["date", "code"], how="left", validate="one_to_one"
        )
        # A supplementary web sample. The full file is checked against actual closes.
        data = list(
            p.map(
                verify,
                [r["day"] for r in json.loads((HERE / "szcheck.json").read_text())],
            )
        )
    mask = (f.shares > 0) & (f.close > 0)
    z = f[mask].copy()
    delta = (z.close * z.shares - z.amount).abs()
    z["yuan"] = delta <= 1.01
    z["agree"] = z.yuan | (delta < 0.005 * z.shares)
    z.to_csv(
        HERE / "szprices.csv.gz",
        index=False,
        compression={"method": "gzip", "mtime": 0},
    )
    c = z.groupby("date").agree.agg(["size", "sum", "mean"])
    print(
        len(data),
        sum(t["checked"] for t in data),
        len(f),
        len(z),
        z.agree.sum(),
        len(c),
        c.min(),
        z[~z.agree].head(),
    )
    assert len(c) == 129 and c["mean"].min() > 0.90
    (HERE / "szcheck.json").write_text(json.dumps(data, indent=2) + "\n")


if __name__ == "__main__":
    main()
