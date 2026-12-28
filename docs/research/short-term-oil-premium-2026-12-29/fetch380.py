"""Reuse L-365 notice/NAV collection. Preserve both mainland close sources."""

import json
import os
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "short-term-qdii-transfer-2026-12-28"))
os.environ["L365_CACHE"] = os.getenv("L380_CACHE", "/tmp/bw380/cache")
import re
from datetime import datetime, timedelta, timezone

import fetch365 as lib

get = lib.get
END = lib.END

lib.HERE = HERE
FUNDS = {"501018": "南方原油", "160723": "嘉实原油", "161129": "易方达原油"}


def quotes(c):
    symbol = ("sh" if c.startswith("5") else "sz") + c
    text, meta = lib.get(
        f"https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?symbol={symbol}&scale=240&ma=no&datalen=3000"
    )
    rows = [
        [x[k] for k in ["day", "open", "close", "high", "low", "volume"]]
        for x in json.loads(text)
        if "2017-12-01" <= x["day"] <= lib.END
    ]
    print(c, len(rows), rows[0][0], rows[-1][0], flush=True)
    link, actions = lib.fhsp(c)
    q = {}
    sources = []
    for y in [2017, 2019, 2021, 2023, 2025]:
        end = min(f"{y + 1}-12-31", lib.END)
        text, m = lib.get(
            f"https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param={symbol},day,{y}-01-01,{end},640,"
        )
        sources.append(m)
        for d, o, p, *_ in json.loads(text)["data"][symbol]["day"]:
            assert d not in q
            q[d] = [o, p, _[2]]
    print(c, len(q), actions, flush=True)
    return {
        "rows": rows,
        "meta": meta,
        "name": FUNDS[c],
        "actions": actions,
        "link": link,
    }, {"rows": q, "meta": sources}


def evidence(c):
    sources = []
    notices = []
    seen = set()
    for i in range(1, 101):
        text, meta = get(
            f"https://api.fund.eastmoney.com/f10/JJGG?fundcode={c}&pageIndex={i}&pageSize=100&type=0"
        )
        sources.append(meta)
        payload = json.loads(text)
        rows = payload["Data"]
        assert rows and all(r["FUNDCODE"] == c for r in rows)
        for r in rows:
            day, title, aid = r["PUBLISHDATEDesc"], r["TITLE"], r["ID"]
            if "2018-01-02" <= day <= END and re.search("溢价|停牌|复牌", title):
                if aid not in seen:
                    notices.append([day, title, aid])
                seen.add(aid)
        if (
            i * 100 >= payload["TotalCount"]
            or min(r["PUBLISHDATEDesc"] for r in rows) < "2018-01-02"
        ):
            break
    else:
        raise ValueError(c)
    text, meta = get(f"https://fund.eastmoney.com/pingzhongdata/{c}.js")
    sources.append(meta)
    data = json.loads(re.search(r"Data_netWorthTrend\s*=\s*(\[.*?\]);", text).group(1))
    nav = {}
    for r in data:
        d = (
            datetime.fromtimestamp(r["x"] / 1000, timezone(timedelta(hours=8)))
            .date()
            .isoformat()
        )
        if "2018-01-02" <= d <= END and r["y"]:
            nav[d] = r["y"]
    print(c, "nav", len(nav), "notices", len(notices), flush=True)
    return {"nav": nav, "sources": sources, "notices": notices}


if __name__ == "__main__":
    lib.TMP.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(3) as pool:
        ev = {c: pool.submit(evidence, c) for c in FUNDS}
        prices = {c: pool.submit(quotes, c) for c in FUNDS}
        lib.write("evidence", {c: f.result() for c, f in ev.items()})
        lib.write("prices", {c: f.result()[0] for c, f in prices.items()})
        lib.write("mirror", {c: f.result()[1] for c, f in prices.items()})
