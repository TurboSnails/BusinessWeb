"""Download the new product panel. Cached by URL for restarts."""

import gzip
import hashlib
import json
import os
import re
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
OLD = HERE.parent / "short-term-twins-2026-12-25"
sys.path.insert(0, str(OLD))
from fetch188 import fhsp

TMP = Path(os.getenv("L365_CACHE", "/tmp/bw365/cache"))
FUNDS = {
    "513100": "国泰纳指 100",
    "159941": "广发纳指 100",
    "513030": "华安德国 DAX",
    "513080": "华安法国 CAC40",
}
END = "2026-11-27"


def get(url):
    file = TMP / hashlib.sha256(url.encode()).hexdigest()
    if not file.exists():
        time.sleep(0.6)
        b = subprocess.check_output(
            [
                "curl",
                "-fsSL",
                "--compressed",
                "--retry",
                "3",
                "--retry-all-errors",
                "--max-time",
                "20",
                "-A",
                "Mozilla/5.0",
                "-e",
                "https://fundf10.eastmoney.com/",
                url,
            ]
        )
        assert len(b) > 250, url
        file.write_bytes(b)
    b = file.read_bytes()
    return b.decode(), {"url": url, "sha256": hashlib.sha256(b).hexdigest()}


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
            if "2022-06-01" <= day <= END and re.search("溢价|停牌|复牌", title):
                if aid not in seen:
                    notices.append([day, title, aid])
                seen.add(aid)
        if (
            i * 100 >= payload["TotalCount"]
            or min(r["PUBLISHDATEDesc"] for r in rows) < "2022-06-01"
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
        if "2022-06-01" <= d <= END and r["y"]:
            nav[d] = r["y"]
    print(c, "nav", len(nav), "notices", len(notices), flush=True)
    return {"nav": nav, "sources": sources, "notices": notices}


def europe(c):
    url = f"https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?symbol=sh{c}&scale=240&ma=no&datalen=2000"
    text, meta = get(url)
    rows = [
        [x[k] for k in ["day", "open", "close", "high", "low", "volume"]]
        for x in json.loads(text)
        if "2022-01-01" <= x["day"] <= END
    ]
    assert rows[0][0] == "2022-01-04" and rows[-1][0] == END
    link, actions = fhsp(c)
    print(c, len(rows), actions, flush=True)
    q = {}
    sources = []
    for y in [2022, 2024, 2026]:
        end = min(f"{y + 1}-12-31", END)
        text, m = get(
            f"https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=sh{c},day,{y}-01-01,{end},640,"
        )
        sources.append(m)
        for d, o, p, *_ in json.loads(text)["data"]["sh" + c]["day"]:
            assert d not in q
            q[d] = [o, p]
    return {
        "meta": meta,
        "rows": rows,
        "name": FUNDS[c],
        "actions": actions,
        "link": link,
    }, {"rows": q, "meta": sources}


def write(key, data):
    (HERE / (key + ".json.gz")).write_bytes(
        gzip.compress(
            json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode(),
            mtime=0,
        )
    )


def run():
    TMP.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(3) as pool:
        ev = {c: pool.submit(evidence, c) for c in FUNDS}
        eu = {c: pool.submit(europe, c) for c in ["513030", "513080"]}
        write("evidence", {c: e.result() for c, e in ev.items()})
        quotes = {c: e.result() for c, e in eu.items()}
        write("prices", {c: r[0] for c, r in quotes.items()})
        write("mirror", {c: r[1] for c, r in quotes.items()})


if __name__ == "__main__":
    run()
