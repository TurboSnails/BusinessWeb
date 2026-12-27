"""Optional rebuild of the raw cache. Market feeds and fund roster are rolling."""

import json
import re
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

LIST = "https://fund.eastmoney.com/js/fundcode_search.js"
END = "2026-11-27"


def universe(raw):
    s = raw.decode()
    return {
        c: n
        for c, _, n, t, *_ in json.loads(s[s.index("[") : s.rindex("]") + 1])
        if t.lower() == "reits"
    }


def urls(c):
    symbol = ("sh" if c.startswith("5") else "sz") + c
    return {
        "action": f"https://fundf10.eastmoney.com/fhsp_{c}.html",
        "sina": f"https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?symbol={symbol}&scale=240&ma=no&datalen=5000",
        "verified": f"https://api.fund.eastmoney.com/f10/JJGG?fundcode={c}&pageIndex=1&pageSize=100&type=2",
    }


def annual(c, y):
    symbol = ("sh" if c.startswith("5") else "sz") + c
    return f"https://web.ifzq.gtimg.cn/appstock/app/newfqkline/get?param={symbol},day,{y}-01-01,{y + 1}-12-31,640,"


def notes(x):
    assert x["ErrCode"] == 0 and len(x["Data"] or []) == x["TotalCount"]
    return [
        r
        for r in x["Data"] or []
        if r["PUBLISHDATEDesc"] <= END
        and re.search("分红|收益分配|利润分配", r["TITLE"])
    ]


def pdf(k):
    return f"https://pdf.dfcfw.com/pdf/H2_{k}_1.pdf"


def main(cache):
    cache.mkdir(parents=True, exist_ok=True)

    def fetch(name, url):
        f = cache / name
        if not f.exists() or not f.stat().st_size:
            time.sleep(0.45)
            b = subprocess.check_output(
                [
                    "curl",
                    "-fsSL",
                    "--compressed",
                    "-e",
                    "https://fundf10.eastmoney.com/",
                    "--max-time",
                    "25",
                    "--retry",
                    "2",
                    url,
                ]
            )
            f.write_bytes(b)
            return b
        return f.read_bytes()

    def one(c):
        raw = {k: fetch(c + "-" + k, url) for k, url in urls(c).items()}
        ss = json.loads(raw["sina"] or "null")
        for y in range(int(ss[0]["day"][:4]) if ss else 2021, 2027, 2):
            fetch(c + "-" + str(y), annual(c, y))
        for doc in notes(json.loads(raw["verified"])):
            k = doc["ID"]
            fetch(k + ".pdf", pdf(k))

    with ThreadPoolExecutor(4) as pool:
        list(pool.map(one, universe(fetch("list", LIST))))


if __name__ == "__main__":
    main(Path(sys.argv[1]))
